export type StaffRole = 'super_admin' | 'admin' | 'staff';

export type OrderType = 'dine_in' | 'takeaway';

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'preparing'
  | 'ready'
  | 'completed'
  | 'cancelled';

export interface Restaurant {
  id: string;
  name: string;
  slug: string;
  country: string;
  city: string;
  default_language: string;
  is_active: boolean;
}

export interface RestaurantSettings {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  tagline?: string | null;
  accent_color?: string | null;
  logo_url: string | null;
  address: string;
  phone: string;
  description: string;
  currency: 'PKR';
  opening_hours: string;
  tax_percent: number;
  service_charge_percent: number;
  is_accepting_orders: boolean;
  dine_in_enabled: boolean;
  takeaway_enabled: boolean;
  require_table_pin?: boolean;
  updated_at?: string;
}

export interface TablePinConfig {
  require_table_pin: boolean;
  pin_code: string | null;
}

export interface Category {
  id: string;
  restaurant_id: string;
  name: string;
  slug: string;
  description: string | null;
  image_url: string | null;
  display_order: number;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface MenuOptionChoice {
  id: string;
  label: string;
  price_delta: number;
}

export interface MenuOptionGroup {
  id: string;
  name: string;
  required: boolean;
  max_select: number;
  choices: MenuOptionChoice[];
}

export interface MenuItem {
  id: string;
  restaurant_id: string;
  category_id: string;
  name: string;
  description: string;
  price: number;
  image_url: string | null;
  is_available: boolean;
  is_popular: boolean;
  options_json: MenuOptionGroup[];
  display_order: number;
  created_at?: string;
  updated_at?: string;
}

export interface RestaurantTable {
  id: string;
  restaurant_id: string;
  table_code: string;
  label: string;
  capacity: number;
  is_active: boolean;
  created_at?: string;
}

export interface SelectedCartOption {
  group_id: string;
  group_name: string;
  choice_id: string;
  label: string;
  price_delta: number;
}

export interface CartItem {
  cart_key: string;
  menu_item_id: string;
  name: string;
  image_url: string | null;
  unit_price: number;
  selected_options: SelectedCartOption[];
  options_price_delta: number;
  quantity: number;
  special_instructions: string;
  is_available: boolean;
}

export interface OrderItem {
  id: string;
  order_id?: string;
  menu_item_id?: string | null;
  item_name_snapshot: string;
  unit_price_snapshot: number;
  selected_options_json: SelectedCartOption[];
  options_price_delta: number;
  quantity: number;
  line_total: number;
  special_instructions: string | null;
}

export interface OrderStatusHistoryEntry {
  id: string;
  order_id?: string;
  previous_status: OrderStatus | null;
  new_status: OrderStatus;
  note: string | null;
  created_at: string;
}

export interface StaffOrder {
  id: string;
  restaurant_id: string;
  order_number: string;
  tracking_code: string;
  order_type: OrderType;
  table_id: string | null;
  table_code_snapshot: string | null;
  customer_name: string;
  customer_phone: string | null;
  special_instructions: string | null;
  payment_method: 'cash';
  subtotal: number;
  tax_amount: number;
  service_charge_amount: number;
  total_amount: number;
  status: OrderStatus;
  created_at: string;
  updated_at: string;
  order_items?: OrderItem[];
  order_status_history?: OrderStatusHistoryEntry[];
}

export interface PublicTrackedOrder {
  id: string;
  order_number: string;
  tracking_code: string;
  order_type: OrderType;
  table_code_snapshot: string | null;
  customer_name: string;
  customer_phone_masked: string | null;
  special_instructions: string | null;
  payment_method: 'cash';
  subtotal: number;
  tax_amount: number;
  service_charge_amount: number;
  total_amount: number;
  status: OrderStatus;
  created_at: string;
  updated_at: string;
  restaurant_name: string;
  restaurant_phone: string | null;
  restaurant_address: string | null;
  items: OrderItem[];
  history: OrderStatusHistoryEntry[];
}

export interface PlaceOrderResponse {
  order_id: string;
  order_number: string;
  tracking_code: string;
  subtotal: number;
  tax_amount: number;
  service_charge_amount: number;
  total_amount: number;
  status: OrderStatus;
  created_at: string;
  duplicate?: boolean;
}

export interface StaffProfile {
  id: string;
  restaurant_id: string;
  full_name: string;
  email: string;
  role: StaffRole;
  is_active: boolean;
}

export interface DashboardStats {
  total_orders: number;
  today_revenue: number;
  pending_orders: number;
  completed_orders: number;
}

export type WhatsAppTemplateCategory =
  | 'thank_you'
  | 'new_item'
  | 'promo'
  | 'discount'
  | 'greeting'
  | 'custom';

export type CampaignChannel = 'click_to_chat' | 'cloud_api';

export type CampaignRecipientStatus =
  | 'queued'
  | 'opened_in_whatsapp'
  | 'api_submitted'
  | 'delivered'
  | 'failed'
  | 'skipped_opt_out';

export interface CustomerRecord {
  id: string;
  restaurant_id: string;
  phone_normalized: string;
  phone_display: string;
  full_name: string | null;
  first_order_at: string;
  last_order_at: string;
  total_orders: number;
  total_spent: number;
  last_order_id: string | null;
  last_order_number: string | null;
  last_order_summary: string | null;
  marketing_opt_in: boolean;
  marketing_opt_in_at: string | null;
  marketing_opt_out_at: string | null;
  notes: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface WhatsAppTemplate {
  id: string;
  restaurant_id: string;
  title: string;
  category: WhatsAppTemplateCategory;
  body: string;
  is_transactional: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface MarketingCampaign {
  id: string;
  restaurant_id: string;
  name: string;
  channel: CampaignChannel;
  message_body: string;
  template_id: string | null;
  total_recipients: number;
  opened_count: number;
  submitted_count: number;
  delivered_count: number;
  failed_count: number;
  created_by: string | null;
  created_at: string;
}

export interface MarketingCampaignRecipient {
  id: string;
  campaign_id: string;
  restaurant_id: string;
  customer_id: string;
  phone_normalized: string;
  rendered_message: string;
  status: CampaignRecipientStatus;
  error_message: string | null;
  opened_at: string | null;
  created_at: string;
  updated_at: string;
}
