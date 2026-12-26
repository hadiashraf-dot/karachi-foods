export type StaffRole = 'super_admin' | 'admin' | 'staff';

export type OrderType = 'dine_in' | 'takeaway';

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'preparing'
  | 'ready'
  | 'completed'
  | 'cancelled';

export type PaymentMethod = 'cash' | 'easypaisa' | 'bank_transfer';

export type PaymentStatus = 'unpaid' | 'pending_verification' | 'paid' | 'rejected';

export type WaiterCallStatus = 'pending' | 'acknowledged' | 'resolved';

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
  // Extended features
  google_review_url?: string | null;
  easypaisa_account_title?: string | null;
  easypaisa_account_number?: string | null;
  bank_name?: string | null;
  bank_account_title?: string | null;
  bank_account_number?: string | null;
  bank_iban?: string | null;
  payment_instructions?: string | null;
  online_payments_enabled?: boolean;
  reviews_enabled?: boolean;
  waiter_calls_enabled?: boolean;
  marketing_consent_label?: string | null;
  whatsapp_cloud_enabled?: boolean;
  whatsapp_default_template_name?: string | null;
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

export interface CustomerReview {
  id: string;
  restaurant_id?: string;
  order_id?: string;
  order_number?: string;
  customer_name?: string;
  rating: number;
  feedback: string | null;
  admin_response: string | null;
  responded_by?: string | null;
  responded_at: string | null;
  created_at: string;
}

export interface WaiterCall {
  id: string;
  restaurant_id: string;
  table_id: string | null;
  table_code_snapshot: string;
  order_id?: string | null;
  order_number?: string | null;
  status: WaiterCallStatus;
  note: string | null;
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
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
  payment_method: PaymentMethod;
  payment_status?: PaymentStatus;
  payment_reference?: string | null;
  payment_receipt_path?: string | null;
  payment_verified_by?: string | null;
  payment_verified_at?: string | null;
  payment_rejection_reason?: string | null;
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
  payment_method: PaymentMethod;
  payment_status?: PaymentStatus;
  payment_reference?: string | null;
  payment_rejection_reason?: string | null;
  subtotal: number;
  tax_amount: number;
  service_charge_amount: number;
  total_amount: number;
  status: OrderStatus;
  created_at: string;
  updated_at: string;
  restaurant_name: string;
  restaurant_logo_url?: string | null;
  restaurant_phone: string | null;
  restaurant_address: string | null;
  google_review_url?: string | null;
  reviews_enabled?: boolean;
  waiter_calls_enabled?: boolean;
  review?: CustomerReview | null;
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
  payment_method?: PaymentMethod;
  payment_status?: PaymentStatus;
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
  | 'manually_confirmed'
  | 'skipped'
  | 'api_submitted'
  | 'delivered'
  | 'failed'
  | 'skipped_opt_out';

export interface CustomerRecord {
  id: string;
  restaurant_id: string;
  phone_normalized: string;
  phone_e164?: string | null;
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
  confirmed_count?: number;
  skipped_count?: number;
  submitted_count: number;
  delivered_count: number;
  failed_count: number;
  is_paused?: boolean;
  created_by: string | null;
  created_at: string;
}

export interface MarketingCampaignRecipient {
  id: string;
  campaign_id: string;
  restaurant_id: string;
  customer_id: string;
  phone_normalized: string;
  customer_name?: string | null;
  rendered_message: string;
  status: CampaignRecipientStatus;
  error_message: string | null;
  opened_at: string | null;
  confirmed_at?: string | null;
  skipped_at?: string | null;
  created_at: string;
  updated_at: string;
}

