# DineFlow Pakistan — Karachi Foods QR Ordering System

A production-ready restaurant QR ordering and management platform dedicated to **Karachi Foods** (Karachi, Pakistan · PKR / Rs.).

Built with React, TypeScript, Vite, Tailwind CSS, React Router, Lucide React, QRCode, and **Supabase** (PostgreSQL, Authentication, Realtime, Storage).

## Routes

### Customer (Public)
- `/menu/karachi-foods` (supports `?table=01`) — QR digital menu, categories, search, item customization modal, cart drawer
- `/checkout` — Dine-In (locked to QR table) or Takeaway (Pakistani phone `03XXXXXXXXX` validation), cash payment, idempotent submission
- `/order-confirmation?code=ORDER_CODE` — Dedicated confirmation page loaded directly from Supabase
- `/track?code=ORDER_CODE` — Independent live order tracking timeline (Supabase Realtime Broadcast + polling fallback)
- `/setup` — Interactive setup & environment checklist

### Staff (Protected by Supabase Auth & Role Policies)
- `/login` — Staff email/password login
- `/dashboard` — Live KPIs (Total Orders, Today's Revenue in PKR, Pending, Completed) & recent orders
- `/orders` — Incoming order queue with Realtime updates, audio chime alert (with mute toggle), status filters, and transitions
- `/menu-management` — Add/Edit/Delete food items, Supabase Storage uploads, availability & bestseller toggles, customizations
- `/categories` — Add/Edit/Reorder/Hide/Safe-Delete categories (reassignment required if items exist)
- `/tables` — Tables 01–10 management, QR code generation, PNG download, printable QR sheet
- `/settings` — Configurable restaurant name, logo upload, address, contact, opening hours, tax/service charge %, ordering toggles

## Installation

```bash
npm install
cp .env.example .env
npm run dev
```

## Supabase Setup

1. Create a new Supabase project.
2. Open **SQL Editor** and execute `supabase/schema.sql`.
   - Creates `restaurants`, `profiles`, `restaurant_settings`, `categories`, `menu_items`, `restaurant_tables`, `orders`, `order_items`, and `order_status_history`.
   - Enables Row Level Security (RLS) on every table.
   - Adds secure `SECURITY DEFINER` RPCs:
     - `place_order(...)` — transactional order placement validating availability, options, table, phone format, idempotency key, and server-side PKR totals.
     - `get_order_by_code(...)` — returns only the single matching order with masked phone number for safe public tracking.
     - `update_order_status(...)` — staff-only status update logging into `order_status_history`.
     - `safe_delete_category(...)` — blocks deletion of non-empty categories unless reassigned.
     - `get_dashboard_stats(...)` — live Asia/Karachi daily revenue and order counters.
   - Configures the `menu-images` Storage bucket with public read and admin-only write policies.
   - Adds `orders` to the `supabase_realtime` publication.
3. Execute `supabase/seed.sql` in **SQL Editor** to seed Karachi Foods, 6 initial categories, Tables 01–10, and starter menu items (no fake orders).
4. In **Authentication -> Users**, create your first admin account (email & password), then run (replace the email with yours):

```sql
INSERT INTO public.profiles (id, restaurant_id, full_name, email, role, is_active)
SELECT u.id, r.id, 'Karachi Foods Admin', u.email, 'super_admin', true
FROM auth.users u
CROSS JOIN public.restaurants r
WHERE lower(u.email) = lower('admin@karachifoods.pk')
  AND r.slug = 'karachi-foods'
ON CONFLICT (id) DO UPDATE SET role = 'super_admin', is_active = true;
```

5. Set your frontend environment variables in `.env` (never include a `service_role` key):

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_KEY
VITE_APP_URL=https://karachi-foods-liart.vercel.app
VITE_RESTAURANT_SLUG=karachi-foods
```

## Vercel Deployment

`vercel.json` is pre-configured with SPA rewrites so direct URL access and browser refreshes work across all routes.

1. Push this repository to GitHub.
2. Import the project into Vercel.
3. Add `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_APP_URL`, and `VITE_RESTAURANT_SLUG` under **Project Settings -> Environment Variables**.
4. Deploy with the default Vite build command (`npm run build`) and output directory (`dist`).
5. Print your table QR codes **after** `VITE_APP_URL` is set to your live domain so customers are never routed to `localhost`.
