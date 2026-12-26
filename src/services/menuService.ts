import { requireSupabase } from './supabase';
import { DEFAULT_RESTAURANT_SLUG } from '../lib/format';
import type {
  Category,
  MenuItem,
  MenuOptionGroup,
  Restaurant,
  RestaurantSettings,
  RestaurantTable,
} from '../types/database';

export interface MenuBundle {
  restaurant: Restaurant;
  settings: RestaurantSettings;
  categories: Category[];
  items: MenuItem[];
  activeTable: RestaurantTable | null;
}

function normalizeOptions(raw: unknown): MenuOptionGroup[] {
  if (!Array.isArray(raw)) return [];
  return raw as MenuOptionGroup[];
}

export async function fetchRestaurantAndMenu(
  slug: string = DEFAULT_RESTAURANT_SLUG,
  tableCode?: string | null
): Promise<MenuBundle> {
  const sb = requireSupabase();

  const { data: restaurant, error: restErr } = await sb
    .from('restaurants')
    .select('id, name, slug, country, city, default_language, is_active')
    .eq('slug', slug)
    .eq('is_active', true)
    .single();

  if (restErr || !restaurant) {
    throw new Error(restErr?.message || 'Restaurant not found or currently inactive.');
  }

  const [settingsRes, categoriesRes, itemsRes, tableRes] = await Promise.all([
    sb
      .from('restaurant_settings')
      .select('*')
      .eq('restaurant_id', restaurant.id)
      .single(),
    sb
      .from('categories')
      .select('*')
      .eq('restaurant_id', restaurant.id)
      .eq('is_active', true)
      .order('display_order', { ascending: true })
      .order('name', { ascending: true }),
    sb
      .from('menu_items')
      .select('*')
      .eq('restaurant_id', restaurant.id)
      .order('display_order', { ascending: true })
      .order('name', { ascending: true }),
    tableCode && tableCode.trim()
      ? sb
          .from('restaurant_tables')
          .select('id, restaurant_id, table_code, label, capacity, is_active')
          .eq('restaurant_id', restaurant.id)
          .ilike('table_code', tableCode.trim().replace(/[%_\\]/g, '\\$&'))
          .eq('is_active', true)
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (settingsRes.error || !settingsRes.data) {
    throw new Error(settingsRes.error?.message || 'Unable to load restaurant settings.');
  }
  if (categoriesRes.error) {
    throw new Error(categoriesRes.error.message);
  }
  if (itemsRes.error) {
    throw new Error(itemsRes.error.message);
  }

  const categories = (categoriesRes.data || []) as Category[];
  const activeCatIds = new Set(categories.map((c) => c.id));
  const items = ((itemsRes.data || []) as Array<Record<string, unknown>>)
    .filter((row) => activeCatIds.has(String(row.category_id)))
    .map((row) => ({
      ...(row as unknown as MenuItem),
      name: String(row.name || ''),
      description: String(row.description || ''),
      price: Number(row.price) || 0,
      options_json: normalizeOptions(row.options_json),
    }));

  const rawSettings = settingsRes.data as RestaurantSettings;
  const settings: RestaurantSettings = {
    ...rawSettings,
    tax_percent: Number(rawSettings.tax_percent) || 0,
    service_charge_percent: Number(rawSettings.service_charge_percent) || 0,
  };

  return {
    restaurant: restaurant as Restaurant,
    settings,
    categories,
    items,
    activeTable: (tableRes.data as RestaurantTable | null) || null,
  };
}

export async function fetchPublicSettings(
  slug: string = DEFAULT_RESTAURANT_SLUG
): Promise<RestaurantSettings> {
  const sb = requireSupabase();
  const { data: restaurant, error: restErr } = await sb
    .from('restaurants')
    .select('id')
    .eq('slug', slug)
    .eq('is_active', true)
    .single();

  if (restErr || !restaurant) {
    throw new Error('Restaurant not found.');
  }

  const { data: settings, error } = await sb
    .from('restaurant_settings')
    .select('*')
    .eq('restaurant_id', restaurant.id)
    .single();

  if (error || !settings) {
    throw new Error(error?.message || 'Unable to load restaurant settings.');
  }

  return {
    ...(settings as RestaurantSettings),
    tax_percent: Number(settings.tax_percent) || 0,
    service_charge_percent: Number(settings.service_charge_percent) || 0,
  };
}
