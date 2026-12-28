import { requireSupabase, supabase } from './supabase';
import { broadcastOrderStatusChange } from './orderService';
import type {
  Category,
  DashboardStats,
  MenuItem,
  MenuOptionGroup,
  OrderStatus,
  RestaurantSettings,
  RestaurantTable,
  StaffOrder,
  StaffProfile,
  TablePinConfig,
} from '../types/database';

export async function signInStaff(email: string, password: string): Promise<StaffProfile> {
  const sb = requireSupabase();
  const { data, error } = await sb.auth.signInWithPassword({
    email: email.trim(),
    password,
  });

  if (error || !data.user) {
    throw new Error(error?.message || 'Invalid email or password.');
  }

  const profile = await fetchStaffProfile(data.user.id);
  if (!profile || !profile.is_active) {
    await sb.auth.signOut();
    throw new Error('This account does not have active staff permissions.');
  }

  return profile;
}

export async function signOutStaff(): Promise<void> {
  if (!supabase) return;
  await supabase.auth.signOut();
}

export async function fetchStaffProfile(userId: string): Promise<StaffProfile | null> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('profiles')
    .select('id, restaurant_id, full_name, email, role, is_active')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  return (data as StaffProfile | null) || null;
}

export async function fetchDashboardStats(restaurantId: string): Promise<DashboardStats> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('get_dashboard_stats', {
    p_restaurant_id: restaurantId,
  });

  if (error) {
    throw new Error(error.message);
  }

  const raw = (data || {}) as Record<string, unknown>;
  return {
    total_orders: Number(raw.total_orders) || 0,
    today_revenue: Number(raw.today_revenue) || 0,
    pending_orders: Number(raw.pending_orders) || 0,
    completed_orders: Number(raw.completed_orders) || 0,
  };
}

export async function fetchStaffOrders(
  restaurantId: string,
  statusFilter: OrderStatus | 'all' = 'all',
  limit = 100
): Promise<StaffOrder[]> {
  const sb = requireSupabase();

  let query = sb
    .from('orders')
    .select('*, order_items(*), order_status_history(*)')
    .eq('restaurant_id', restaurantId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (statusFilter !== 'all') {
    query = query.eq('status', statusFilter);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(error.message);
  }

  return ((data || []) as StaffOrder[]).map((order) => ({
    ...order,
    subtotal: Number(order.subtotal) || 0,
    tax_amount: Number(order.tax_amount) || 0,
    service_charge_amount: Number(order.service_charge_amount) || 0,
    total_amount: Number(order.total_amount) || 0,
    order_items: (order.order_items || []).map((item) => ({
      ...item,
      unit_price_snapshot: Number(item.unit_price_snapshot) || 0,
      options_price_delta: Number(item.options_price_delta) || 0,
      line_total: Number(item.line_total) || 0,
    })),
    order_status_history: order.order_status_history || [],
  }));
}

export async function changeOrderStatus(
  orderId: string,
  trackingCode: string,
  newStatus: OrderStatus,
  note?: string
): Promise<{ status: OrderStatus; changed: boolean }> {
  const sb = requireSupabase();
  let { data, error } = await sb.rpc('update_order_status', {
    p_order_id: orderId,
    p_new_status: newStatus,
    p_note: note || null,
  });

  // Backwards-compatible secure RPC fallback: if the database still enforces
  // pending -> confirmed -> preparing (before running 20261226_kds_waiter_reviews_refinement.sql),
  // perform both steps through update_order_status so RLS, staff checks, row locks,
  // and order_status_history remain strictly enforced.
  if (
    error &&
    newStatus === 'preparing' &&
    /status transition.*pending.*preparing/i.test(error.message || '')
  ) {
    const confirmStep = await sb.rpc('update_order_status', {
      p_order_id: orderId,
      p_new_status: 'confirmed',
      p_note: note || 'Accepted in kitchen display',
    });

    if (confirmStep.error) {
      throw new Error(confirmStep.error.message || 'Unable to accept order before preparing.');
    }

    const prepareStep = await sb.rpc('update_order_status', {
      p_order_id: orderId,
      p_new_status: 'preparing',
      p_note: note || 'Moved to preparing',
    });
    data = prepareStep.data;
    error = prepareStep.error;
  }

  if (error) {
    throw new Error(error.message || 'Unable to update order status.');
  }

  const result = data as { status?: OrderStatus; changed?: boolean } | null;
  const effectiveStatus = result?.status || newStatus;
  const changed = result?.changed !== false;

  // Trigger live refresh for open customer tracking pages only when status actually changed
  if (changed) {
    void broadcastOrderStatusChange(trackingCode, effectiveStatus);
  }

  return { status: effectiveStatus, changed };
}

let orderChannelSeq = 0;

export function subscribeToRestaurantOrders(
  restaurantId: string,
  onInsert: (order: StaffOrder) => void,
  onUpdate: () => void,
  onConnectionChange?: (connected: boolean) => void
): () => void {
  if (!supabase || !restaurantId) {
    onConnectionChange?.(false);
    return () => {};
  }

  const sb = supabase;
  orderChannelSeq += 1;
  const topic = `staff-orders-${restaurantId}-${orderChannelSeq}`;

  try {
    const channel = sb
      .channel(topic)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'orders',
          filter: `restaurant_id=eq.${restaurantId}`,
        },
        (payload) => {
          onInsert(payload.new as StaffOrder);
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'orders',
          filter: `restaurant_id=eq.${restaurantId}`,
        },
        () => {
          onUpdate();
        }
      )
      .subscribe((status) => {
        onConnectionChange?.(status === 'SUBSCRIBED');
      });

    return () => {
      try {
        void sb.removeChannel(channel);
      } catch {
        // Ignore cleanup errors during unmount
      }
    };
  } catch (err) {
    console.warn('Orders realtime subscription skipped:', err);
    onConnectionChange?.(false);
    return () => {};
  }
}

// ---------------- CATEGORIES ----------------
export async function fetchAllCategories(restaurantId: string): Promise<Category[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('categories')
    .select('*')
    .eq('restaurant_id', restaurantId)
    .order('display_order', { ascending: true })
    .order('name', { ascending: true });

  if (error) throw new Error(error.message);
  return (data || []) as Category[];
}

export async function createCategory(
  payload: Omit<Category, 'id' | 'created_at' | 'updated_at'>
): Promise<Category> {
  const sb = requireSupabase();
  const { data, error } = await sb.from('categories').insert(payload).select().single();
  if (error) throw new Error(error.message);
  return data as Category;
}

export async function updateCategory(
  id: string,
  payload: Partial<Omit<Category, 'id' | 'restaurant_id' | 'created_at' | 'updated_at'>>
): Promise<Category> {
  const sb = requireSupabase();
  const { data, error } = await sb.from('categories').update(payload).eq('id', id).select().single();
  if (error) throw new Error(error.message);
  return data as Category;
}

export async function deleteCategorySafely(categoryId: string, reassignToId?: string | null): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.rpc('safe_delete_category', {
    p_category_id: categoryId,
    p_reassign_to: reassignToId || null,
  });
  if (error) throw new Error(error.message);
}

// ---------------- MENU ITEMS ----------------
export async function fetchAllMenuItems(restaurantId: string): Promise<MenuItem[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('menu_items')
    .select('*')
    .eq('restaurant_id', restaurantId)
    .order('display_order', { ascending: true })
    .order('name', { ascending: true });

  if (error) throw new Error(error.message);
  return ((data || []) as Array<Record<string, unknown>>).map((row) => ({
    ...(row as unknown as MenuItem),
    price: Number(row.price) || 0,
    options_json: Array.isArray(row.options_json) ? (row.options_json as MenuOptionGroup[]) : [],
  }));
}

export async function saveMenuItem(
  payload: Omit<MenuItem, 'id' | 'created_at' | 'updated_at'>,
  existingId?: string
): Promise<MenuItem> {
  const sb = requireSupabase();
  const query = existingId
    ? sb.from('menu_items').update(payload).eq('id', existingId).select().single()
    : sb.from('menu_items').insert(payload).select().single();
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return {
    ...(data as MenuItem),
    price: Number((data as MenuItem).price) || 0,
    options_json: Array.isArray((data as MenuItem).options_json)
      ? (data as MenuItem).options_json
      : [],
  };
}

export async function toggleMenuItemFlag(
  id: string,
  patch: Partial<Pick<MenuItem, 'is_available' | 'is_popular'>>
): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from('menu_items').update(patch).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteMenuItem(id: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from('menu_items').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// ---------------- TABLES ----------------
export async function fetchAllTables(restaurantId: string): Promise<RestaurantTable[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('restaurant_tables')
    .select('*')
    .eq('restaurant_id', restaurantId)
    .order('table_code', { ascending: true });

  if (error) throw new Error(error.message);
  return (data || []) as RestaurantTable[];
}

export async function saveTable(
  payload: Omit<RestaurantTable, 'id' | 'created_at'>,
  existingId?: string
): Promise<RestaurantTable> {
  const sb = requireSupabase();
  const query = existingId
    ? sb.from('restaurant_tables').update(payload).eq('id', existingId).select().single()
    : sb.from('restaurant_tables').insert(payload).select().single();
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data as RestaurantTable;
}

export async function deleteTable(id: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from('restaurant_tables').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// ---------------- SETTINGS ----------------
export async function fetchRestaurantIdentity(
  restaurantId: string
): Promise<{ id: string; slug: string; name: string } | null> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('restaurants')
    .select('id, slug, name')
    .eq('id', restaurantId)
    .maybeSingle();
  if (error) return null;
  return (data as { id: string; slug: string; name: string } | null) || null;
}

export async function fetchRestaurantSettings(restaurantId: string): Promise<RestaurantSettings> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('restaurant_settings')
    .select('*')
    .eq('restaurant_id', restaurantId)
    .single();
  if (error) throw new Error(error.message);
  return {
    ...(data as RestaurantSettings),
    tax_percent: Number((data as RestaurantSettings).tax_percent) || 0,
    service_charge_percent: Number((data as RestaurantSettings).service_charge_percent) || 0,
  };
}

export async function updateRestaurantSettings(
  restaurantId: string,
  patch: Partial<Omit<RestaurantSettings, 'id' | 'restaurant_id' | 'currency' | 'updated_at'>>
): Promise<RestaurantSettings> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('restaurant_settings')
    .update(patch)
    .eq('restaurant_id', restaurantId)
    .select()
    .single();
  if (error) throw new Error(error.message);
  return {
    ...(data as RestaurantSettings),
    tax_percent: Number((data as RestaurantSettings).tax_percent) || 0,
    service_charge_percent: Number((data as RestaurantSettings).service_charge_percent) || 0,
  };
}

// ---------------- TABLE VERIFICATION PIN ----------------
export async function fetchTablePin(restaurantId: string): Promise<{
  supported: boolean;
  config: TablePinConfig;
}> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('get_table_pin', {
    p_restaurant_id: restaurantId,
  });

  if (error) {
    if (error.code === 'PGRST202' || /could not find the function/i.test(error.message)) {
      return {
        supported: false,
        config: { require_table_pin: false, pin_code: null },
      };
    }
    throw new Error(error.message);
  }

  const raw = (data || {}) as { require_table_pin?: boolean; pin_code?: string | null };
  return {
    supported: true,
    config: {
      require_table_pin: Boolean(raw.require_table_pin),
      pin_code: raw.pin_code || null,
    },
  };
}

export async function saveTablePin(
  restaurantId: string,
  requirePin: boolean,
  pinCode: string | null
): Promise<TablePinConfig> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('set_table_pin', {
    p_restaurant_id: restaurantId,
    p_require: requirePin,
    p_pin: pinCode ? pinCode.trim() : null,
  });

  if (error) {
    throw new Error(error.message);
  }

  const raw = (data || {}) as { require_table_pin?: boolean; pin_code?: string | null };
  return {
    require_table_pin: Boolean(raw.require_table_pin),
    pin_code: raw.pin_code || null,
  };
}
