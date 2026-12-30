import pg from 'pg';
import bcrypt from 'bcryptjs';
import { config } from './config.js';

const { Pool, types } = pg;

// PostgreSQL DATE is a calendar date, not a timestamp. Keep it as YYYY-MM-DD
// so a date entered in Jakarta cannot move to the previous day when JSON is sent.
types.setTypeParser(1082, (value) => value);

const sslConfig = config.useSsl ? { rejectUnauthorized: config.dbSslRejectUnauthorized } : false;

export const pool = new Pool(
  config.databaseUrl
    ? { connectionString: config.databaseUrl, ssl: sslConfig }
    : { ...config.db, ssl: sslConfig }
);

export async function initializeDatabase() {
  await pool.query(`
    CREATE OR REPLACE FUNCTION set_row_updated_at()
    RETURNS TRIGGER AS $$
    BEGIN
      NEW.updated_at = NOW();
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;

    -- =========================================================================
    -- 1. IDENTITY & RBAC
    -- =========================================================================
    CREATE TABLE IF NOT EXISTS admins (
      id SERIAL PRIMARY KEY,
      email VARCHAR(255) UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      display_name VARCHAR(100) NOT NULL DEFAULT 'Administrator',
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_login_at TIMESTAMPTZ
    );

    ALTER TABLE admins ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
    ALTER TABLE admins ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 1;

    CREATE TABLE IF NOT EXISTS audit_logs (
      id BIGSERIAL PRIMARY KEY,
      admin_id INTEGER REFERENCES admins(id) ON DELETE SET NULL,
      action VARCHAR(100) NOT NULL,
      details JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS audit_logs_admin_created_idx ON audit_logs (admin_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs (created_at DESC);

    CREATE TABLE IF NOT EXISTS roles (
      id SERIAL PRIMARY KEY,
      role_key VARCHAR(80) UNIQUE NOT NULL,
      name VARCHAR(100) UNIQUE NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      is_system BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS permissions (
      id SERIAL PRIMARY KEY,
      permission_key VARCHAR(100) UNIQUE NOT NULL,
      label VARCHAR(120) NOT NULL,
      area VARCHAR(80) NOT NULL,
      is_system BOOLEAN NOT NULL DEFAULT TRUE
    );

    ALTER TABLE permissions ADD COLUMN IF NOT EXISTS is_system BOOLEAN NOT NULL DEFAULT TRUE;

    CREATE TABLE IF NOT EXISTS role_permissions (
      role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
      permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
      PRIMARY KEY (role_id, permission_id)
    );

    CREATE TABLE IF NOT EXISTS admin_roles (
      admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
      role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
      PRIMARY KEY (admin_id, role_id)
    );

    -- =========================================================================
    -- 2. PLATFORM TEMPLATE CATALOG
    -- =========================================================================
    CREATE TABLE IF NOT EXISTS invitation_templates (
      id SERIAL PRIMARY KEY,
      template_key VARCHAR(80) UNIQUE NOT NULL,
      name VARCHAR(160) NOT NULL,
      slug VARCHAR(120) UNIQUE NOT NULL,
      category VARCHAR(60) NOT NULL DEFAULT 'Modern',
      description TEXT NOT NULL DEFAULT '',
      primary_color VARCHAR(7) NOT NULL DEFAULT '#1f2937',
      accent_color VARCHAR(7) NOT NULL DEFAULT '#e6ff66',
      font_pair VARCHAR(120) NOT NULL DEFAULT 'Manrope + DM Mono',
      base_price NUMERIC(14, 2) NOT NULL DEFAULT 150000 CHECK (base_price >= 0),
      status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
      is_featured BOOLEAN NOT NULL DEFAULT FALSE,
      design_data JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE invitation_templates ADD COLUMN IF NOT EXISTS design_data JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE invitation_templates ADD COLUMN IF NOT EXISTS base_price NUMERIC(14, 2) NOT NULL DEFAULT 150000;
    CREATE INDEX IF NOT EXISTS invitation_templates_status_cat_idx ON invitation_templates (status, category);

    -- =========================================================================
    -- 3. SELLERS (B2B RESELLERS / TENANTS)
    -- =========================================================================
    CREATE TABLE IF NOT EXISTS sellers (
      id SERIAL PRIMARY KEY,
      admin_id INTEGER UNIQUE REFERENCES admins(id) ON DELETE SET NULL,
      seller_id VARCHAR(50) UNIQUE NOT NULL,
      seller_name VARCHAR(160) NOT NULL,
      seller_email VARCHAR(255) UNIQUE NOT NULL,
      seller_domain VARCHAR(255) UNIQUE NOT NULL,
      whatsapp_number VARCHAR(30),
      brand_tagline VARCHAR(240),
      registered_on DATE NOT NULL DEFAULT CURRENT_DATE,
      expiry_date DATE,
      billing_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (billing_amount >= 0),
      revenue_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (revenue_amount >= 0),
      billing_cycle VARCHAR(20) NOT NULL DEFAULT 'yearly' CHECK (billing_cycle IN ('monthly', 'yearly')),
      billing_currency CHAR(3) NOT NULL DEFAULT 'IDR',
      status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'expired')),
      access_reactivated_at TIMESTAMPTZ,
      access_override BOOLEAN NOT NULL DEFAULT FALSE,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS billing_amount NUMERIC(14, 2) NOT NULL DEFAULT 0;
    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS revenue_amount NUMERIC(14, 2) NOT NULL DEFAULT 0;
    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS billing_cycle VARCHAR(20) NOT NULL DEFAULT 'yearly';
    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS billing_currency CHAR(3) NOT NULL DEFAULT 'IDR';
    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS admin_id INTEGER UNIQUE REFERENCES admins(id) ON DELETE SET NULL;
    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS access_reactivated_at TIMESTAMPTZ;
    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS access_override BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS whatsapp_number VARCHAR(30);
    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS brand_tagline VARCHAR(240);
    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS brand_color VARCHAR(7) NOT NULL DEFAULT '#1c1917';
    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS accent_color VARCHAR(7) NOT NULL DEFAULT '#d4a84f';
    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS hero_title VARCHAR(200);
    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS about_text TEXT;
    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS instagram_handle VARCHAR(80);
    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS office_address VARCHAR(240);
    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS logo_url TEXT;
    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS self_edit_price_delta NUMERIC(14, 2) NOT NULL DEFAULT 50000;
    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS payment_config JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS partner_type VARCHAR(30) NOT NULL DEFAULT 'reseller';
    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS referred_code_used VARCHAR(40);
    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS referral_reward_settled BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS referral_settled_at TIMESTAMPTZ;
    CREATE INDEX IF NOT EXISTS sellers_status_expiry_idx ON sellers (status, expiry_date);
    CREATE INDEX IF NOT EXISTS sellers_partner_type_idx ON sellers (partner_type);

    CREATE TABLE IF NOT EXISTS seller_invoices (
      id SERIAL PRIMARY KEY,
      seller_row_id INTEGER NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
      invoice_number VARCHAR(100) UNIQUE NOT NULL,
      amount NUMERIC(14, 2) NOT NULL CHECK (amount >= 0),
      currency CHAR(3) NOT NULL DEFAULT 'IDR',
      billing_cycle VARCHAR(20) NOT NULL,
      expiry_date DATE,
      days_remaining INTEGER,
      issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      due_date DATE,
      status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'paid', 'overdue')),
      paid_at TIMESTAMPTZ,
      email_text TEXT NOT NULL
    );

    ALTER TABLE seller_invoices ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;
    CREATE INDEX IF NOT EXISTS seller_invoices_seller_status_idx ON seller_invoices (seller_row_id, status);

    CREATE TABLE IF NOT EXISTS seller_subscription_payments (
      id SERIAL PRIMARY KEY,
      payment_ref VARCHAR(60) UNIQUE NOT NULL,
      seller_row_id INTEGER NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
      seller_admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
      seller_invoice_id INTEGER REFERENCES seller_invoices(id) ON DELETE SET NULL,
      plan_code VARCHAR(30) NOT NULL DEFAULT 'monthly' CHECK (plan_code IN ('monthly', 'yearly', 'wo_yearly')),
      original_amount NUMERIC(14, 2),
      discount_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
      amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
      currency CHAR(3) NOT NULL DEFAULT 'IDR',
      payment_method VARCHAR(30) NOT NULL DEFAULT 'qris',
      gateway_provider VARCHAR(40) NOT NULL DEFAULT 'custom_qris',
      gateway_reference VARCHAR(160),
      qris_payload TEXT,
      qris_image_url TEXT,
      gateway_checkout_url TEXT,
      gateway_raw_response JSONB NOT NULL DEFAULT '{}'::jsonb,
      referral_code_used VARCHAR(40),
      status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'expired', 'failed', 'cancelled')),
      expires_at TIMESTAMPTZ NOT NULL,
      paid_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE seller_subscription_payments ADD COLUMN IF NOT EXISTS original_amount NUMERIC(14, 2);
    ALTER TABLE seller_subscription_payments ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(14, 2) NOT NULL DEFAULT 0;
    ALTER TABLE seller_subscription_payments ADD COLUMN IF NOT EXISTS referral_code_used VARCHAR(40);
    UPDATE seller_subscription_payments SET original_amount = amount WHERE original_amount IS NULL;
    DO $$
    BEGIN
      ALTER TABLE seller_subscription_payments DROP CONSTRAINT IF EXISTS seller_subscription_payments_plan_code_check;
      ALTER TABLE seller_subscription_payments
        ADD CONSTRAINT seller_subscription_payments_plan_code_check
        CHECK (plan_code IN ('monthly', 'yearly', 'wo_yearly'));
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
    CREATE INDEX IF NOT EXISTS seller_sub_payments_seller_status_idx
      ON seller_subscription_payments (seller_row_id, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS seller_sub_payments_admin_idx
      ON seller_subscription_payments (seller_admin_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS seller_invoice_designs (
      seller_id INTEGER PRIMARY KEY REFERENCES admins(id) ON DELETE CASCADE,
      business_name VARCHAR(160) NOT NULL DEFAULT '',
      primary_color VARCHAR(7) NOT NULL DEFAULT '#1f2937',
      accent_color VARCHAR(7) NOT NULL DEFAULT '#e6ff66',
      footer_note VARCHAR(280) NOT NULL DEFAULT 'Terima kasih atas kepercayaan Anda.',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    -- Seller's curated template storefront catalog (reseller pricing & visibility)
    CREATE TABLE IF NOT EXISTS seller_template_catalog (
      seller_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
      template_id INTEGER NOT NULL REFERENCES invitation_templates(id) ON DELETE CASCADE,
      is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      selling_price NUMERIC(14, 2) NOT NULL DEFAULT 150000 CHECK (selling_price >= 0),
      self_edit_price NUMERIC(14, 2) CHECK (self_edit_price >= 0),
      custom_name VARCHAR(160),
      custom_description TEXT,
      display_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (seller_id, template_id)
    );

    ALTER TABLE seller_template_catalog ADD COLUMN IF NOT EXISTS is_enabled BOOLEAN NOT NULL DEFAULT TRUE;
    ALTER TABLE seller_template_catalog ADD COLUMN IF NOT EXISTS selling_price NUMERIC(14, 2) NOT NULL DEFAULT 150000;
    ALTER TABLE seller_template_catalog ADD COLUMN IF NOT EXISTS self_edit_price NUMERIC(14, 2);
    ALTER TABLE seller_template_catalog ADD COLUMN IF NOT EXISTS custom_name VARCHAR(160);
    ALTER TABLE seller_template_catalog ADD COLUMN IF NOT EXISTS custom_description TEXT;
    ALTER TABLE seller_template_catalog ADD COLUMN IF NOT EXISTS display_order INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE seller_template_catalog ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

    -- =========================================================================
    -- 4. CLIENTS, ORDERS & BILLING (B2C END-CUSTOMERS OF EACH SELLER)
    -- =========================================================================
    CREATE TABLE IF NOT EXISTS clients (
      id SERIAL PRIMARY KEY,
      seller_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE RESTRICT,
      seller_profile_id INTEGER REFERENCES sellers(id) ON DELETE SET NULL,
      client_admin_id INTEGER REFERENCES admins(id) ON DELETE SET NULL,
      client_code VARCHAR(80),
      company_name VARCHAR(160) NOT NULL,
      contact_name VARCHAR(120),
      email VARCHAR(255),
      phone VARCHAR(50),
      project_name VARCHAR(180),
      revenue NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (revenue >= 0),
      currency CHAR(3) NOT NULL DEFAULT 'IDR',
      deadline DATE,
      status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'on_hold', 'completed')),
      payment_method VARCHAR(10) NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'tempo')),
      payment_due_date DATE,
      template_id INTEGER REFERENCES invitation_templates(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE clients ADD COLUMN IF NOT EXISTS seller_profile_id INTEGER REFERENCES sellers(id) ON DELETE SET NULL;
    ALTER TABLE clients ADD COLUMN IF NOT EXISTS client_code VARCHAR(80);
    ALTER TABLE clients ADD COLUMN IF NOT EXISTS payment_method VARCHAR(10) NOT NULL DEFAULT 'cash';
    ALTER TABLE clients ADD COLUMN IF NOT EXISTS payment_due_date DATE;
    ALTER TABLE clients ADD COLUMN IF NOT EXISTS template_id INTEGER REFERENCES invitation_templates(id) ON DELETE SET NULL;
    ALTER TABLE clients ADD COLUMN IF NOT EXISTS client_admin_id INTEGER REFERENCES admins(id) ON DELETE SET NULL;
    ALTER TABLE clients ALTER COLUMN project_name DROP NOT NULL;

    CREATE UNIQUE INDEX IF NOT EXISTS clients_seller_client_code_unique
      ON clients (seller_id, client_code) WHERE client_code IS NOT NULL;
    CREATE INDEX IF NOT EXISTS clients_seller_status_idx ON clients (seller_id, status);
    CREATE INDEX IF NOT EXISTS clients_client_admin_idx ON clients (client_admin_id);

    CREATE TABLE IF NOT EXISTS invoices (
      id SERIAL PRIMARY KEY,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      invoice_number VARCHAR(80) UNIQUE NOT NULL,
      amount NUMERIC(14, 2) NOT NULL CHECK (amount >= 0),
      currency CHAR(3) NOT NULL DEFAULT 'IDR',
      due_date DATE,
      status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'paid', 'overdue')),
      sent_at TIMESTAMPTZ,
      paid_at TIMESTAMPTZ,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE invoices ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;
    CREATE INDEX IF NOT EXISTS invoices_client_status_idx ON invoices (client_id, status);

    CREATE TABLE IF NOT EXISTS client_wallets (
      client_id INTEGER PRIMARY KEY REFERENCES clients(id) ON DELETE CASCADE,
      balance NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (balance >= 0),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS client_topups (
      id BIGSERIAL PRIMARY KEY,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
      status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
      note VARCHAR(280) NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      processed_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS client_topups_client_created_idx ON client_topups (client_id, created_at DESC);

    -- =========================================================================
    -- 5. INVITATION WORKSPACES, MEDIA ASSETS, REVISIONS, GUESTS & RSVPS
    -- =========================================================================
    CREATE TABLE IF NOT EXISTS client_template_workspaces (
      client_id INTEGER PRIMARY KEY REFERENCES clients(id) ON DELETE CASCADE,
      seller_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
      template_id INTEGER NOT NULL REFERENCES invitation_templates(id) ON DELETE RESTRICT,
      public_slug VARCHAR(140) UNIQUE,
      invitation_title VARCHAR(180),
      is_published BOOLEAN NOT NULL DEFAULT FALSE,
      allow_client_edit BOOLEAN NOT NULL DEFAULT FALSE,
      published_at TIMESTAMPTZ,
      view_count INTEGER NOT NULL DEFAULT 0,
      design_data JSONB NOT NULL DEFAULT '{}'::jsonb,
      asset_data JSONB NOT NULL DEFAULT '{}'::jsonb,
      share_config JSONB NOT NULL DEFAULT '{}'::jsonb,
      status VARCHAR(20) NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMPTZ
    );

    ALTER TABLE client_template_workspaces ADD COLUMN IF NOT EXISTS asset_data JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE client_template_workspaces ADD COLUMN IF NOT EXISTS share_config JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE client_template_workspaces ADD COLUMN IF NOT EXISTS public_slug VARCHAR(140);
    ALTER TABLE client_template_workspaces ADD COLUMN IF NOT EXISTS invitation_title VARCHAR(180);
    ALTER TABLE client_template_workspaces ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE client_template_workspaces ADD COLUMN IF NOT EXISTS allow_client_edit BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE client_template_workspaces ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ;
    ALTER TABLE client_template_workspaces ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
    ALTER TABLE client_template_workspaces ADD COLUMN IF NOT EXISTS expired_cleaned_at TIMESTAMPTZ;
    ALTER TABLE client_template_workspaces ADD COLUMN IF NOT EXISTS view_count INTEGER NOT NULL DEFAULT 0;

    UPDATE client_template_workspaces
    SET expires_at = COALESCE(published_at, created_at, NOW()) + INTERVAL '30 days'
    WHERE expires_at IS NULL;

    CREATE UNIQUE INDEX IF NOT EXISTS client_template_workspaces_public_slug_unique
      ON client_template_workspaces (public_slug) WHERE public_slug IS NOT NULL;
    CREATE INDEX IF NOT EXISTS client_template_workspaces_seller_status_idx
      ON client_template_workspaces (seller_id, status);
    CREATE INDEX IF NOT EXISTS client_template_workspaces_expires_at_idx
      ON client_template_workspaces (expires_at) WHERE expires_at IS NOT NULL;

    CREATE TABLE IF NOT EXISTS workspace_uploads (
      id BIGSERIAL PRIMARY KEY,
      seller_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      file_type VARCHAR(10) NOT NULL CHECK (file_type IN ('image', 'music')),
      original_name VARCHAR(255) NOT NULL,
      mime_type VARCHAR(100) NOT NULL,
      byte_size INTEGER NOT NULL CHECK (byte_size > 0 AND byte_size <= 5242880),
      file_data BYTEA NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS workspace_uploads_seller_created_idx
      ON workspace_uploads (seller_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS workspace_uploads_seller_client_idx
      ON workspace_uploads (seller_id, client_id);

    CREATE TABLE IF NOT EXISTS design_revisions (
      id BIGSERIAL PRIMARY KEY,
      scope VARCHAR(20) NOT NULL CHECK (scope IN ('template', 'workspace')),
      template_id INTEGER REFERENCES invitation_templates(id) ON DELETE CASCADE,
      client_id INTEGER REFERENCES clients(id) ON DELETE CASCADE,
      saved_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
      label VARCHAR(160) NOT NULL DEFAULT '',
      design_data JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (
        (scope = 'template' AND template_id IS NOT NULL) OR
        (scope = 'workspace' AND client_id IS NOT NULL)
      )
    );
    CREATE INDEX IF NOT EXISTS design_revisions_client_idx ON design_revisions (client_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS design_revisions_template_idx ON design_revisions (template_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS invitation_guests (
      id BIGSERIAL PRIMARY KEY,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      seller_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
      salutation VARCHAR(40) NOT NULL DEFAULT 'Bapak/Ibu/Saudara/i',
      guest_name VARCHAR(160) NOT NULL,
      guest_group VARCHAR(80) NOT NULL DEFAULT 'Umum',
      phone VARCHAR(40),
      max_pax INTEGER NOT NULL DEFAULT 2 CHECK (max_pax >= 1 AND max_pax <= 20),
      sent_status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (sent_status IN ('pending', 'sent')),
      sent_at TIMESTAMPTZ,
      checkin_code VARCHAR(32),
      checked_in_at TIMESTAMPTZ,
      checked_in_pax INTEGER,
      notes VARCHAR(200) NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE invitation_guests ADD COLUMN IF NOT EXISTS salutation VARCHAR(40) NOT NULL DEFAULT 'Bapak/Ibu/Saudara/i';
    ALTER TABLE invitation_guests ADD COLUMN IF NOT EXISTS sent_status VARCHAR(20) NOT NULL DEFAULT 'pending';
    ALTER TABLE invitation_guests ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ;
    ALTER TABLE invitation_guests ADD COLUMN IF NOT EXISTS checkin_code VARCHAR(32);
    ALTER TABLE invitation_guests ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ;
    ALTER TABLE invitation_guests ADD COLUMN IF NOT EXISTS checked_in_pax INTEGER;
    ALTER TABLE invitation_guests ADD COLUMN IF NOT EXISTS notes VARCHAR(200) NOT NULL DEFAULT '';
    UPDATE invitation_guests
      SET checkin_code = 'CHK-' || client_id::text || '-' || UPPER(SUBSTRING(MD5(id::text || '-' || guest_name), 1, 6))
      WHERE checkin_code IS NULL OR checkin_code = '';
    CREATE UNIQUE INDEX IF NOT EXISTS invitation_guests_client_name_unique
      ON invitation_guests (client_id, LOWER(guest_name));
    CREATE UNIQUE INDEX IF NOT EXISTS invitation_guests_checkin_code_unique
      ON invitation_guests (checkin_code) WHERE checkin_code IS NOT NULL;

    CREATE TABLE IF NOT EXISTS storefront_orders (
      id SERIAL PRIMARY KEY,
      seller_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
      template_id INTEGER REFERENCES invitation_templates(id) ON DELETE SET NULL,
      buyer_name VARCHAR(160) NOT NULL,
      couple_names VARCHAR(180) NOT NULL,
      buyer_phone VARCHAR(40) NOT NULL,
      buyer_email VARCHAR(255),
      event_date DATE,
      quoted_price NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (quoted_price >= 0),
      notes TEXT NOT NULL DEFAULT '',
      status VARCHAR(20) NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'converted', 'rejected')),
      converted_client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS storefront_orders_seller_status_idx
      ON storefront_orders (seller_id, status, created_at DESC);

    CREATE TABLE IF NOT EXISTS payment_transactions (
      id SERIAL PRIMARY KEY,
      order_ref VARCHAR(60) UNIQUE NOT NULL,
      seller_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
      client_admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
      template_id INTEGER NOT NULL REFERENCES invitation_templates(id) ON DELETE RESTRICT,
      package_tier VARCHAR(20) NOT NULL DEFAULT 'managed' CHECK (package_tier IN ('managed', 'self_edit')),
      couple_names VARCHAR(180) NOT NULL,
      buyer_name VARCHAR(160) NOT NULL,
      buyer_phone VARCHAR(40) NOT NULL,
      event_date DATE,
      notes TEXT NOT NULL DEFAULT '',
      base_amount NUMERIC(14, 2) NOT NULL CHECK (base_amount >= 0),
      tier_adjustment NUMERIC(14, 2) NOT NULL DEFAULT 0,
      unique_code INTEGER NOT NULL DEFAULT 0,
      total_amount NUMERIC(14, 2) NOT NULL CHECK (total_amount >= 0),
      payment_method VARCHAR(40) NOT NULL DEFAULT 'qris',
      gateway_provider VARCHAR(30) NOT NULL DEFAULT 'direct_pro',
      gateway_reference VARCHAR(120),
      gateway_snap_token TEXT,
      gateway_redirect_url TEXT,
      payment_proof_base64 TEXT,
      payment_proof_name VARCHAR(255),
      status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'awaiting_verification', 'paid', 'expired', 'cancelled')),
      expires_at TIMESTAMPTZ NOT NULL,
      paid_at TIMESTAMPTZ,
      created_client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE payment_transactions ADD COLUMN IF NOT EXISTS qris_payload TEXT;
    ALTER TABLE payment_transactions ADD COLUMN IF NOT EXISTS qris_image_url TEXT;
    ALTER TABLE payment_transactions ADD COLUMN IF NOT EXISTS gateway_raw_response JSONB NOT NULL DEFAULT '{}'::jsonb;
    CREATE INDEX IF NOT EXISTS payment_transactions_seller_status_idx
      ON payment_transactions (seller_id, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS payment_transactions_client_idx
      ON payment_transactions (client_admin_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS seller_leads (
      id SERIAL PRIMARY KEY,
      full_name VARCHAR(160) NOT NULL,
      business_name VARCHAR(180) NOT NULL,
      whatsapp_number VARCHAR(40) NOT NULL,
      email VARCHAR(255),
      plan_interest VARCHAR(40) NOT NULL DEFAULT 'monthly',
      estimated_monthly_clients VARCHAR(40) NOT NULL DEFAULT '5-15',
      notes TEXT NOT NULL DEFAULT '',
      source VARCHAR(120) NOT NULL DEFAULT 'landing_page',
      status VARCHAR(25) NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'qualified', 'converted', 'lost')),
      admin_notes TEXT NOT NULL DEFAULT '',
      converted_seller_id INTEGER REFERENCES sellers(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE seller_leads ADD COLUMN IF NOT EXISTS partner_type VARCHAR(30) NOT NULL DEFAULT 'reseller';
    ALTER TABLE seller_leads ADD COLUMN IF NOT EXISTS referral_code VARCHAR(40);
    CREATE INDEX IF NOT EXISTS seller_leads_status_created_idx
      ON seller_leads (status, created_at DESC);

    -- =========================================================================
    -- 5B. AFFILIATE PROGRAM, CLICKS, ONE-TIME COMMISSIONS & PAYOUTS
    -- =========================================================================
    CREATE TABLE IF NOT EXISTS affiliates (
      id SERIAL PRIMARY KEY,
      admin_id INTEGER UNIQUE NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
      affiliate_code VARCHAR(40) UNIQUE NOT NULL,
      full_name VARCHAR(160) NOT NULL,
      email VARCHAR(255) UNIQUE NOT NULL,
      whatsapp_number VARCHAR(30),
      bank_name VARCHAR(80),
      bank_account_number VARCHAR(60),
      bank_account_name VARCHAR(160),
      commission_rate NUMERIC(5, 4) NOT NULL DEFAULT 0.3000 CHECK (commission_rate >= 0 AND commission_rate <= 1),
      referral_discount_amount NUMERIC(14, 2) NOT NULL DEFAULT 100000 CHECK (referral_discount_amount >= 0),
      available_balance NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (available_balance >= 0),
      total_earned NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (total_earned >= 0),
      total_withdrawn NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (total_withdrawn >= 0),
      status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS affiliates_code_idx ON affiliates (UPPER(affiliate_code));
    CREATE INDEX IF NOT EXISTS affiliates_status_idx ON affiliates (status);

    ALTER TABLE sellers ADD COLUMN IF NOT EXISTS referred_by_affiliate_id INTEGER REFERENCES affiliates(id) ON DELETE SET NULL;
    CREATE INDEX IF NOT EXISTS sellers_referred_affiliate_idx ON sellers (referred_by_affiliate_id);
    ALTER TABLE seller_subscription_payments ADD COLUMN IF NOT EXISTS referral_affiliate_id INTEGER REFERENCES affiliates(id) ON DELETE SET NULL;

    CREATE TABLE IF NOT EXISTS affiliate_clicks (
      id BIGSERIAL PRIMARY KEY,
      affiliate_id INTEGER NOT NULL REFERENCES affiliates(id) ON DELETE CASCADE,
      referral_code VARCHAR(40) NOT NULL,
      landing_path VARCHAR(200) NOT NULL DEFAULT '/landing.html',
      utm_source VARCHAR(120),
      visitor_hash VARCHAR(64),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS affiliate_clicks_aff_created_idx ON affiliate_clicks (affiliate_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS affiliate_commissions (
      id BIGSERIAL PRIMARY KEY,
      affiliate_id INTEGER NOT NULL REFERENCES affiliates(id) ON DELETE CASCADE,
      referred_seller_row_id INTEGER UNIQUE NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
      subscription_payment_id INTEGER UNIQUE REFERENCES seller_subscription_payments(id) ON DELETE SET NULL,
      referral_code_used VARCHAR(40) NOT NULL,
      partner_type VARCHAR(30) NOT NULL DEFAULT 'reseller',
      plan_code VARCHAR(30) NOT NULL,
      original_amount NUMERIC(14, 2) NOT NULL CHECK (original_amount >= 0),
      discount_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
      net_paid_amount NUMERIC(14, 2) NOT NULL CHECK (net_paid_amount >= 0),
      commission_rate NUMERIC(5, 4) NOT NULL DEFAULT 0.3000,
      commission_amount NUMERIC(14, 2) NOT NULL CHECK (commission_amount >= 0),
      status VARCHAR(20) NOT NULL DEFAULT 'credited' CHECK (status IN ('credited', 'reversed')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS affiliate_commissions_aff_created_idx ON affiliate_commissions (affiliate_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS affiliate_payouts (
      id BIGSERIAL PRIMARY KEY,
      payout_ref VARCHAR(60) UNIQUE NOT NULL,
      affiliate_id INTEGER NOT NULL REFERENCES affiliates(id) ON DELETE CASCADE,
      amount NUMERIC(14, 2) NOT NULL CHECK (amount >= 50000),
      bank_name VARCHAR(80) NOT NULL,
      bank_account_number VARCHAR(60) NOT NULL,
      bank_account_name VARCHAR(160) NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'rejected')),
      affiliate_note VARCHAR(280) NOT NULL DEFAULT '',
      admin_note VARCHAR(280) NOT NULL DEFAULT '',
      transfer_reference VARCHAR(120),
      processed_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
      processed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS affiliate_payouts_aff_status_idx ON affiliate_payouts (affiliate_id, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS affiliate_payouts_status_idx ON affiliate_payouts (status, created_at DESC);

    CREATE TABLE IF NOT EXISTS platform_reviews (
      id SERIAL PRIMARY KEY,
      scope VARCHAR(20) NOT NULL CHECK (scope IN ('platform', 'seller')),
      seller_id INTEGER REFERENCES admins(id) ON DELETE CASCADE,
      author_admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
      client_order_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      author_name VARCHAR(160) NOT NULL,
      author_role VARCHAR(160) NOT NULL DEFAULT '',
      rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
      comment TEXT NOT NULL,
      is_published BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS platform_reviews_platform_author_unique
      ON platform_reviews (scope, author_admin_id) WHERE scope = 'platform';
    CREATE UNIQUE INDEX IF NOT EXISTS platform_reviews_seller_author_unique
      ON platform_reviews (scope, author_admin_id, seller_id) WHERE scope = 'seller';
    CREATE INDEX IF NOT EXISTS platform_reviews_lookup_idx
      ON platform_reviews (scope, seller_id, is_published, created_at DESC);

    CREATE TABLE IF NOT EXISTS invitation_rsvps (
      id BIGSERIAL PRIMARY KEY,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      guest_name VARCHAR(160) NOT NULL,
      attendance VARCHAR(20) NOT NULL DEFAULT 'hadir' CHECK (attendance IN ('hadir', 'tidak_hadir', 'ragu')),
      guest_count INTEGER NOT NULL DEFAULT 1 CHECK (guest_count >= 0 AND guest_count <= 20),
      message TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS invitation_rsvps_client_created_idx ON invitation_rsvps (client_id, created_at DESC);

    -- =========================================================================
    -- 6. AUTOMATIC UPDATED_AT TRIGGERS
    -- =========================================================================
    DO $$
    DECLARE
      tbl TEXT;
    BEGIN
      FOREACH tbl IN ARRAY ARRAY[
        'clients',
        'sellers',
        'affiliates',
        'affiliate_payouts',
        'invitation_templates',
        'client_template_workspaces',
        'seller_template_catalog',
        'seller_invoice_designs',
        'client_wallets'
      ] LOOP
        IF NOT EXISTS (
          SELECT 1 FROM pg_trigger WHERE tgname = tbl || '_set_updated_at'
        ) THEN
          EXECUTE format(
            'CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_row_updated_at()',
            tbl || '_set_updated_at',
            tbl
          );
        END IF;
      END LOOP;
    END $$;

    -- =========================================================================
    -- 7. DATA CONSISTENCY BACKFILLS & REPAIRS
    -- =========================================================================
    UPDATE invoices AS invoice
    SET status = 'paid',
        paid_at = COALESCE(invoice.paid_at, invoice.sent_at, invoice.created_at, NOW())
    FROM clients AS client
    WHERE invoice.client_id = client.id
      AND client.payment_method = 'cash'
      AND (invoice.status <> 'paid' OR invoice.paid_at IS NULL);

    UPDATE invoices
    SET paid_at = COALESCE(paid_at, sent_at, created_at, NOW())
    WHERE status = 'paid' AND paid_at IS NULL;

    UPDATE sellers s
    SET admin_id = a.id
    FROM admins a
    WHERE s.admin_id IS NULL AND s.seller_email = a.email;

    UPDATE clients c
    SET seller_profile_id = s.id
    FROM sellers s
    WHERE c.seller_profile_id IS NULL AND s.admin_id = c.seller_id;

    UPDATE client_template_workspaces w
    SET public_slug = LOWER(
          REGEXP_REPLACE(COALESCE(c.company_name, 'undangan'), '[^a-zA-Z0-9]+', '-', 'g')
        ) || '-' || w.client_id::text,
        invitation_title = COALESCE(w.invitation_title, c.company_name)
    FROM clients c
    WHERE w.client_id = c.id AND w.public_slug IS NULL;
  `);

  // Repair invoices created before DATE values were kept date-only.
  await pool.query(`
    UPDATE seller_invoices AS invoice
    SET expiry_date = seller.expiry_date,
        due_date = seller.expiry_date,
        days_remaining = (seller.expiry_date - CURRENT_DATE)::int
    FROM sellers AS seller
    WHERE invoice.seller_row_id = seller.id
      AND seller.expiry_date IS NOT NULL
      AND invoice.expiry_date = seller.expiry_date - 1
      AND invoice.due_date = invoice.expiry_date
  `);

  await expireDueSellers();

  // =========================================================================
  // 8. SEED ROLES, PERMISSIONS (NON-DESTRUCTIVE), AND PUBLISHED TEMPLATES
  // =========================================================================
  await pool.query(`
    INSERT INTO admin_roles (admin_id, role_id)
    SELECT ar.admin_id, master.id
    FROM admin_roles ar
    JOIN roles legacy ON legacy.id = ar.role_id AND legacy.role_key = 'user_manager'
    JOIN roles master ON master.role_key = 'master_admin'
    ON CONFLICT DO NOTHING;
    DELETE FROM admin_roles ar USING roles legacy WHERE legacy.id = ar.role_id AND legacy.role_key = 'user_manager';
    DELETE FROM roles WHERE role_key = 'user_manager';
    UPDATE roles SET role_key = 'seller', name = 'Seller', description = 'Manages assigned clients, catalog templates, workspaces, revenue, deadlines, and invoices.' WHERE role_key = 'seller_admin';
    UPDATE roles SET role_key = 'client', name = 'Client', description = 'Client portal access for assigned invitations, guests, RSVPs, and top ups.' WHERE role_key = 'viewer';

    INSERT INTO permissions (permission_key, label, area) VALUES
      ('dashboard.view', 'View dashboard', 'Dashboard'),
      ('users.view', 'View users', 'User management'),
      ('users.manage', 'Create and edit users', 'User management'),
      ('roles.view', 'View roles and access', 'Roles'),
      ('roles.manage', 'Manage roles and permissions', 'Roles'),
      ('clients.view', 'View managed clients', 'Client management'),
      ('clients.manage', 'Create and edit clients', 'Client management'),
      ('invoices.view', 'View invoices', 'Invoicing'),
      ('invoices.manage', 'Create and send invoices', 'Invoicing'),
      ('sellers.view', 'View seller records', 'Seller management'),
      ('sellers.manage', 'Create, edit, and delete sellers', 'Seller management'),
      ('seller_invoices.manage', 'Generate seller invoices', 'Seller invoicing'),
      ('templates.view', 'View invitation templates', 'Template management'),
      ('templates.manage', 'Create and manage invitation templates', 'Template management'),
      ('client.portal.view', 'View client portal', 'Client portal'),
      ('affiliate.portal.view', 'View affiliate portal', 'Affiliate portal'),
      ('affiliates.view', 'View affiliates and commissions', 'Affiliate management'),
      ('affiliates.manage', 'Manage affiliates and process payouts', 'Affiliate management')
    ON CONFLICT (permission_key) DO UPDATE SET label = EXCLUDED.label, area = EXCLUDED.area;

    INSERT INTO roles (role_key, name, description, is_system) VALUES
      ('master_admin', 'Master Administrator', 'Full access to every dashboard feature and permission.', TRUE),
      ('seller', 'Seller', 'Manages assigned clients, template catalog, workspaces, revenue, deadlines, and invoices (Reseller & Mitra WO).', TRUE),
      ('client', 'Client', 'Client portal access for assigned invitations, guests, RSVPs, and top ups.', TRUE),
      ('affiliator', 'Affiliator', 'Promotes Asakisah.id with a unique referral code, tracks clicks & leads, earns 30% first-payment commission, and requests commission payouts.', TRUE)
    ON CONFLICT (role_key) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description;

    -- Master Administrator always receives all permissions (non-destructive).
    INSERT INTO role_permissions (role_id, permission_id)
    SELECT r.id, p.id FROM roles r CROSS JOIN permissions p WHERE r.role_key = 'master_admin'
    ON CONFLICT DO NOTHING;

    -- Seed Seller defaults ONLY if seller role has no permissions assigned yet (preserves custom RBAC edits).
    INSERT INTO role_permissions (role_id, permission_id)
    SELECT r.id, p.id
    FROM roles r
    JOIN permissions p ON p.permission_key IN ('dashboard.view', 'clients.view', 'clients.manage', 'invoices.view', 'invoices.manage')
    WHERE r.role_key = 'seller'
      AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id)
    ON CONFLICT DO NOTHING;

    -- Seed Client defaults ONLY if client role has no permissions assigned yet.
    INSERT INTO role_permissions (role_id, permission_id)
    SELECT r.id, p.id
    FROM roles r
    JOIN permissions p ON p.permission_key IN ('client.portal.view')
    WHERE r.role_key = 'client'
      AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id)
    ON CONFLICT DO NOTHING;

    -- Seed Affiliator defaults ONLY if affiliator role has no permissions assigned yet.
    INSERT INTO role_permissions (role_id, permission_id)
    SELECT r.id, p.id
    FROM roles r
    JOIN permissions p ON p.permission_key IN ('affiliate.portal.view')
    WHERE r.role_key = 'affiliator'
      AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id)
    ON CONFLICT DO NOTHING;

    INSERT INTO invitation_templates (template_key, name, slug, category, description, primary_color, accent_color, font_pair, status, is_featured) VALUES
      ('MELAYU-PADANG', 'Melayu Padang', 'melayu-padang', 'Tradisional', 'Undangan adat Melayu dan Padang dengan nuansa hijau serta aksen emas.', '#83a192', '#ceab2c', 'English111 Vivace BT + Montserrat', 'published', FALSE),
      ('SONGKET', 'Songket', 'songket', 'Tradisional', 'Undangan adat Melayu bernuansa maroon dengan detail songket dan aksen emas.', '#802e32', '#deb55b', 'Cinzel + Playfair Display', 'published', FALSE),
      ('MAROON-ACEH', 'Maroon Aceh', 'maroon-aceh', 'Tradisional', 'Undangan adat Aceh bernuansa maroon dengan ornamen klasik dan aksen emas.', '#771916', '#ebc790', 'CRONDE + Open Sans', 'published', FALSE),
      ('CHINESE-JAVA', 'Chinese Java', 'chinese-java', 'Tradisional', 'Undangan perpaduan nuansa Tionghoa dan Jawa dengan palet krem, maroon, dan emas.', '#573e28', '#d1a046', 'Baskervville + Grenze Gotisch', 'published', FALSE),
      ('SUNDA-X-ACEH', 'Sunda x Aceh', 'sunda-x-aceh', 'Tradisional', 'Undangan perpaduan adat Sunda dan Aceh dengan ornamen hangat dan bingkai klasik.', '#956032', '#956032', 'Montserrat + English111 Vivace BT', 'published', FALSE),
      ('SUNDA-MINANG', 'Sunda Minang', 'sunda-minang', 'Tradisional', 'Undangan perpaduan adat Sunda dan Minang tanpa foto dengan palet maroon dan ilustrasi artistik.', '#49312b', '#b29157', 'Work Sans + Laraboyok', 'published', FALSE),
      ('ADAT-JAWA', 'Adat Jawa', 'adat-jawa', 'Tradisional', 'Undangan pernikahan adat Jawa dengan palet sogan, emas antik, dan ornamen gunungan.', '#14110f', '#c59b48', 'Cormorant Garamond + Plus Jakarta Sans', 'published', FALSE),
      ('ADAT-SUNDA', 'Adat Sunda', 'adat-sunda', 'Tradisional', 'Undangan adat Sunda dengan ornamen wayang, bingkai klasik, dan palet hangat.', '#483e26', '#ae7400', 'Marcellus + Gwendolyn', 'published', FALSE),
      ('BATAK-MERAH', 'Batak Merah', 'batak-merah', 'Tradisional', 'Undangan adat Batak dengan palet merah maroon, ornamen klasik, dan aksen emas.', '#620404', '#bc9a53', 'Modern Antiqua + Carattere', 'published', FALSE),
      ('BETAWI-MINANG', 'Betawi Minang', 'betawi-minang', 'Tradisional', 'Undangan perpaduan adat Betawi dan Minang bernuansa maroon dan krem dengan ornamen klasik.', '#351610', '#861300', 'Playfair + Brigesta', 'published', FALSE),
      ('JAWA-X-BETAWI', 'Jawa x Betawi', 'jawa-x-betawi', 'Tradisional', 'Undangan perpaduan adat Jawa dan Betawi dengan latar hitam serta ornamen emas.', '#202020', '#fee17e', 'Modern Antiqua + Playfair Display', 'published', FALSE),
      ('DAYAK-KALBAR', 'Dayak Kalbar', 'dayak-kalbar', 'Tradisional', 'Undangan adat Dayak Kalbar bernuansa maroon dan krem dengan ornamen tradisional.', '#2b0001', '#f1b33d', 'Playfair + Brigesta', 'published', FALSE),
      ('JAVA-YUMNA', 'Java Yumna', 'java-yumna', 'Tradisional', 'Undangan pernikahan Jawa dan Sumbawa bernuansa biru dengan ornamen wayang, bunga, dan bingkai klasik.', '#3e6692', '#83b2ec', 'Google Sans + Instrument Serif + Lobster', 'published', FALSE),
      ('CRIMSON-IMLEK', 'Crimson Imlek', 'crimson-imlek', 'Tradisional', 'Undangan pernikahan adat Tionghoa bernuansa merah Imlek dan emas kekaisaran dengan animasi lampion berayun, simbol Shuangxi (囍), awan keberuntungan, kelopak bunga plum, dan angpao digital.', '#7d0a0a', '#e7c36a', 'Cinzel + Ma Shan Zheng + Plus Jakarta Sans', 'published', TRUE),
      ('IMPERIAL-DRAGON', 'Imperial Dragon Gold', 'imperial-dragon', 'Tradisional', 'Undangan pernikahan adat Tionghoa bertema Naga Emas Kekaisaran dengan gerbang istana ganda, medali naga emas, lampion berayun, bara emas melayang, awan keberuntungan, dan angpao digital.', '#6b0606', '#e8c266', 'Cinzel + Ma Shan Zheng + Plus Jakarta Sans', 'published', FALSE),
      ('PHOENIX-SILK', 'Phoenix Silk Crimson', 'phoenix-silk', 'Tradisional', 'Undangan pernikahan adat Tionghoa bertema Burung Phoenix Sutra dan bunga Peony merah dengan animasi kipas lipat sutra, lambang phoenix emas, kelopak peony berjatuhan, dan angpao digital.', '#820911', '#f2d179', 'Cormorant Garamond + Ma Shan Zheng + Manrope', 'published', FALSE),
      ('JADE-DYNASTY', 'Jade Dynasty Emerald', 'jade-dynasty', 'Tradisional', 'Undangan pernikahan oriental bernuansa giok zamrud dan emas dengan gerbang bulan melingkar, batang bambu bergoyang, stempel giok ukir, daun bambu melayang, dan angpao digital.', '#0f3d33', '#e2c16b', 'Cinzel + Noto Serif SC + Plus Jakarta Sans', 'published', FALSE),
      ('MING-PORCELAIN', 'Ming Porcelain Blue', 'ming-porcelain', 'Tradisional', 'Undangan pernikahan klasik bertema porselen biru-putih Dinasti Ming (Qinghua) dengan pinggiran emas, motif bunga teratai biru kobalt, gelombang porselen, dan angpao digital.', '#17375e', '#d8b566', 'Playfair Display + Noto Serif SC + Manrope', 'published', FALSE),
      ('BALI-AGUNG', 'Bali Agung Heritage', 'bali-agung', 'Tradisional', 'Undangan pernikahan adat Bali bernuansa merah marun agung dan emas Patra Bali dengan gerbang Candi Bentar berbelah, ukiran Bali klasik, animasi bunga Kamboja jatuh, dan angpao digital.', '#4d1912', '#e8b94c', 'Cinzel + Cormorant Garamond + Manrope', 'published', FALSE),
      ('KERATON-SOLO', 'Keraton Solo Sogan', 'keraton-solo', 'Tradisional', 'Undangan pernikahan adat Jawa Surakarta bernuansa cokelat sogan dan emas keraton dengan motif Gunungan Wayang, batik Parang Sogan, ukiran gebyok emas, dan animasi kelopak melati jatuh.', '#2c1a10', '#d6a94e', 'Cormorant Garamond + Plus Jakarta Sans', 'published', FALSE),
      ('MINANG-BUNDO', 'Minang Bundo Kanduang', 'minang-bundo', 'Tradisional', 'Undangan pernikahan adat Minangkabau bernuansa merah marun agung dan emas songket dengan siluet atap Rumah Gadang bergonjong, mahkota Suntiang emas, tenun Songket Pandai Sikek, dan angpao digital.', '#6e0c0c', '#eab84b', 'Cinzel + Cormorant Garamond + Work Sans', 'published', FALSE),
      ('BUGIS-MAKASSAR', 'Bugis Makassar Silk', 'bugis-makassar', 'Tradisional', 'Undangan pernikahan adat Bugis Makassar bernuansa merah marun sutra Sengkang dan emas Kerajaan Gowa dengan siluet perahu Pinisi layar emas, motif tenun Lontara, animasi kelopak melati & benang sutra, dan angpao digital.', '#691022', '#e8c05f', 'Cinzel + Manrope', 'published', FALSE),
      ('PALEMBANG-AEK', 'Palembang Songket Emas', 'palembang-aek', 'Tradisional', 'Undangan pernikahan adat Palembang Sumatera Selatan bernuansa merah marun kesultanan dan emas Songket Lepus dengan mahkota Aesan Gede, siluet Jembatan Ampera, atap Rumah Limas, animasi kelopak melati & kilau benang emas, serta angpao digital.', '#5c0d14', '#f0c965', 'Cinzel + Playfair Display + Manrope', 'published', FALSE),
      ('TORAJA-TONGKONAN', 'Toraja Tongkonan', 'toraja-tongkonan', 'Tradisional', 'Undangan pernikahan adat Toraja bernuansa merah tanah liat Tongkonan, hitam arang, dan emas ukiran Paqtedong dengan siluet atap Tongkonan berhalus, animasi ukiran Passura'' & kelopak edelweis emas, serta tanda kasih digital.', '#4a1410', '#e0b354', 'Cinzel + Manrope', 'published', FALSE),
      ('SUNDA-PRIANGAN', 'Sunda Priangan Siger', 'sunda-priangan', 'Tradisional', 'Undangan pernikahan adat Sunda Priangan bernuansa cokelat umber hangat dan emas Siger Sunda dengan mahkota Siger berkilau, untaian ronce melati jatuh lembut, kebaya Sunda & batik Mega, serta angpao digital.', '#3c2e1e', '#d9ab4e', 'Marcellus + Dancing Script + Manrope', 'published', FALSE),
      ('ISLAMI-ANDALUSIA', 'Andalusia Islamic Arch', 'islami-andalusia', 'Luxury', 'Undangan pernikahan Islami mewah bertema arsitektur Alhambra Andalusia bernuansa hijau zamrud dalam dan emas antik dengan lengkung tapal kuda, kaligrafi Arab elegan, lentera Maroko berayun berpendar, dan tanda kasih digital.', '#14332a', '#e0be68', 'Cinzel + Amiri + Plus Jakarta Sans', 'published', FALSE),
      ('LAMPUNG-SIGER', 'Lampung Siger Emas', 'lampung-siger', 'Tradisional', 'Undangan pernikahan adat Lampung bernuansa merah marun agung dan emas Siger Pepadun dengan siluet mahkota Siger Lampung sembilan ruji, motif tenun Tapis benang emas berkilau, animasi kelopak melati & bara emas, serta angpao digital.', '#5e0e14', '#f2ca5c', 'Cinzel + Playfair Display + Manrope', 'published', FALSE)
    ON CONFLICT (template_key) DO NOTHING;

    UPDATE invitation_templates
    SET name = 'Java Yumna',
        slug = 'java-yumna',
        category = 'Tradisional',
        description = 'Undangan pernikahan Jawa dan Sumbawa bernuansa biru dengan ornamen wayang, bunga, dan bingkai klasik.',
        primary_color = '#3e6692',
        accent_color = '#83b2ec',
        font_pair = 'Google Sans + Instrument Serif + Lobster',
        status = 'published',
        updated_at = NOW()
    WHERE template_key = 'JAVA-YUMNA';

    UPDATE invitation_templates
    SET name = 'Crimson Imlek',
        slug = 'crimson-imlek',
        category = 'Tradisional',
        description = 'Undangan pernikahan adat Tionghoa bernuansa merah Imlek dan emas kekaisaran dengan animasi lampion berayun, simbol Shuangxi (囍), awan keberuntungan, kelopak bunga plum, dan angpao digital.',
        primary_color = '#7d0a0a',
        accent_color = '#e7c36a',
        font_pair = 'Cinzel + Ma Shan Zheng + Plus Jakarta Sans',
        status = 'published',
        updated_at = NOW()
    WHERE template_key = 'CRIMSON-IMLEK';

    UPDATE invitation_templates
    SET name = 'Imperial Dragon Gold',
        slug = 'imperial-dragon',
        category = 'Tradisional',
        description = 'Undangan pernikahan adat Tionghoa bertema Naga Emas Kekaisaran dengan gerbang istana ganda, medali naga emas, lampion berayun, bara emas melayang, awan keberuntungan, dan angpao digital.',
        primary_color = '#6b0606',
        accent_color = '#e8c266',
        font_pair = 'Cinzel + Ma Shan Zheng + Plus Jakarta Sans',
        base_price = 185000,
        status = 'published',
        updated_at = NOW()
    WHERE template_key = 'IMPERIAL-DRAGON';

    UPDATE invitation_templates
    SET name = 'Phoenix Silk Crimson',
        slug = 'phoenix-silk',
        category = 'Tradisional',
        description = 'Undangan pernikahan adat Tionghoa bertema Burung Phoenix Sutra dan bunga Peony merah dengan animasi kipas lipat sutra, lambang phoenix emas, kelopak peony berjatuhan, dan angpao digital.',
        primary_color = '#820911',
        accent_color = '#f2d179',
        font_pair = 'Cormorant Garamond + Ma Shan Zheng + Manrope',
        base_price = 185000,
        status = 'published',
        updated_at = NOW()
    WHERE template_key = 'PHOENIX-SILK';

    UPDATE invitation_templates
    SET name = 'Jade Dynasty Emerald',
        slug = 'jade-dynasty',
        category = 'Tradisional',
        description = 'Undangan pernikahan oriental bernuansa giok zamrud dan emas dengan gerbang bulan melingkar, batang bambu bergoyang, stempel giok ukir, daun bambu melayang, dan angpao digital.',
        primary_color = '#0f3d33',
        accent_color = '#e2c16b',
        font_pair = 'Cinzel + Noto Serif SC + Plus Jakarta Sans',
        base_price = 180000,
        status = 'published',
        updated_at = NOW()
    WHERE template_key = 'JADE-DYNASTY';

    UPDATE invitation_templates
    SET name = 'Ming Porcelain Blue',
        slug = 'ming-porcelain',
        category = 'Tradisional',
        description = 'Undangan pernikahan klasik bertema porselen biru-putih Dinasti Ming (Qinghua) dengan pinggiran emas, motif bunga teratai biru kobalt, gelombang porselen, dan angpao digital.',
        primary_color = '#17375e',
        accent_color = '#d8b566',
        font_pair = 'Playfair Display + Noto Serif SC + Manrope',
        base_price = 180000,
        status = 'published',
        updated_at = NOW()
    WHERE template_key = 'MING-PORCELAIN';

    UPDATE invitation_templates
    SET name = 'Bali Agung Heritage',
        slug = 'bali-agung',
        category = 'Tradisional',
        description = 'Undangan pernikahan adat Bali bernuansa merah marun agung dan emas Patra Bali dengan gerbang Candi Bentar berbelah, ukiran Bali klasik, animasi bunga Kamboja jatuh, dan angpao digital.',
        primary_color = '#4d1912',
        accent_color = '#e8b94c',
        font_pair = 'Cinzel + Cormorant Garamond + Manrope',
        base_price = 185000,
        status = 'published',
        updated_at = NOW()
    WHERE template_key = 'BALI-AGUNG';

    UPDATE invitation_templates
    SET name = 'Keraton Solo Sogan',
        slug = 'keraton-solo',
        category = 'Tradisional',
        description = 'Undangan pernikahan adat Jawa Surakarta bernuansa cokelat sogan dan emas keraton dengan motif Gunungan Wayang, batik Parang Sogan, ukiran gebyok emas, dan animasi kelopak melati jatuh.',
        primary_color = '#2c1a10',
        accent_color = '#d6a94e',
        font_pair = 'Cormorant Garamond + Plus Jakarta Sans',
        base_price = 175000,
        status = 'published',
        updated_at = NOW()
    WHERE template_key = 'KERATON-SOLO';

    UPDATE invitation_templates
    SET name = 'Minang Bundo Kanduang',
        slug = 'minang-bundo',
        category = 'Tradisional',
        description = 'Undangan pernikahan adat Minangkabau bernuansa merah marun agung dan emas songket dengan siluet atap Rumah Gadang bergonjong, mahkota Suntiang emas, tenun Songket Pandai Sikek, dan angpao digital.',
        primary_color = '#6e0c0c',
        accent_color = '#eab84b',
        font_pair = 'Cinzel + Cormorant Garamond + Work Sans',
        base_price = 180000,
        status = 'published',
        updated_at = NOW()
    WHERE template_key = 'MINANG-BUNDO';

    UPDATE invitation_templates
    SET name = 'Bugis Makassar Silk',
        slug = 'bugis-makassar',
        category = 'Tradisional',
        description = 'Undangan pernikahan adat Bugis Makassar bernuansa merah marun sutra Sengkang dan emas Kerajaan Gowa dengan siluet perahu Pinisi layar emas, motif tenun Lontara, animasi kelopak melati & benang sutra, dan angpao digital.',
        primary_color = '#691022',
        accent_color = '#e8c05f',
        font_pair = 'Cinzel + Manrope',
        base_price = 180000,
        status = 'published',
        updated_at = NOW()
    WHERE template_key = 'BUGIS-MAKASSAR';

    UPDATE invitation_templates
    SET name = 'Palembang Songket Emas',
        slug = 'palembang-aek',
        category = 'Tradisional',
        description = 'Undangan pernikahan adat Palembang Sumatera Selatan bernuansa merah marun kesultanan dan emas Songket Lepus dengan mahkota Aesan Gede, siluet Jembatan Ampera, atap Rumah Limas, animasi kelopak melati & kilau benang emas, serta angpao digital.',
        primary_color = '#5c0d14',
        accent_color = '#f0c965',
        font_pair = 'Cinzel + Playfair Display + Manrope',
        base_price = 185000,
        status = 'published',
        updated_at = NOW()
    WHERE template_key = 'PALEMBANG-AEK';

    UPDATE invitation_templates
    SET name = 'Toraja Tongkonan',
        slug = 'toraja-tongkonan',
        category = 'Tradisional',
        description = 'Undangan pernikahan adat Toraja bernuansa merah tanah liat Tongkonan, hitam arang, dan emas ukiran Paqtedong dengan siluet atap Tongkonan berhalus, animasi ukiran Passura'' & kelopak edelweis emas, serta tanda kasih digital.',
        primary_color = '#4a1410',
        accent_color = '#e0b354',
        font_pair = 'Cinzel + Manrope',
        base_price = 180000,
        status = 'published',
        updated_at = NOW()
    WHERE template_key = 'TORAJA-TONGKONAN';

    UPDATE invitation_templates
    SET name = 'Sunda Priangan Siger',
        slug = 'sunda-priangan',
        category = 'Tradisional',
        description = 'Undangan pernikahan adat Sunda Priangan bernuansa cokelat umber hangat dan emas Siger Sunda dengan mahkota Siger berkilau, untaian ronce melati jatuh lembut, kebaya Sunda & batik Mega, serta angpao digital.',
        primary_color = '#3c2e1e',
        accent_color = '#d9ab4e',
        font_pair = 'Marcellus + Dancing Script + Manrope',
        base_price = 175000,
        status = 'published',
        updated_at = NOW()
    WHERE template_key = 'SUNDA-PRIANGAN';

    UPDATE invitation_templates
    SET name = 'Andalusia Islamic Arch',
        slug = 'islami-andalusia',
        category = 'Luxury',
        description = 'Undangan pernikahan Islami mewah bertema arsitektur Alhambra Andalusia bernuansa hijau zamrud dalam dan emas antik dengan lengkung tapal kuda, kaligrafi Arab elegan, lentera Maroko berayun berpendar, dan tanda kasih digital.',
        primary_color = '#14332a',
        accent_color = '#e0be68',
        font_pair = 'Cinzel + Amiri + Plus Jakarta Sans',
        base_price = 180000,
        status = 'published',
        updated_at = NOW()
    WHERE template_key = 'ISLAMI-ANDALUSIA';

    UPDATE invitation_templates
    SET name = 'Lampung Siger Emas',
        slug = 'lampung-siger',
        category = 'Tradisional',
        description = 'Undangan pernikahan adat Lampung bernuansa merah marun agung dan emas Siger Pepadun dengan siluet mahkota Siger Lampung sembilan ruji, motif tenun Tapis benang emas berkilau, animasi kelopak melati & bara emas, serta angpao digital.',
        primary_color = '#5e0e14',
        accent_color = '#f2ca5c',
        font_pair = 'Cinzel + Playfair Display + Manrope',
        base_price = 180000,
        status = 'published',
        updated_at = NOW()
    WHERE template_key = 'LAMPUNG-SIGER';

    UPDATE invitation_templates
    SET category = 'Game 2D',
        updated_at = NOW()
    WHERE slug IN ('modern-pixel-quest', 'modern-voxel-craft');

    UPDATE invitation_templates
    SET name = 'Adat Jawa Pixel',
        category = 'Game 2D',
        description = 'Undangan pernikahan interaktif bergaya game 2D pixel khas Adat Jawa yang mewakili pesona seluruh Pulau Jawa — dari pesisir hingga keraton & pendopo asri. Gerakkan karakter busana batik & kebaya menyusuri kampung Jawa, kumpulkan hati cinta, sapa warga, hingga pelaminan janur kuning.',
        updated_at = NOW()
    WHERE slug = 'modern-citampi-story';
  `);

  const existing = await pool.query('SELECT id FROM admins WHERE email = $1', [config.adminEmail]);
  if (existing.rowCount === 0) {
    const passwordHash = await bcrypt.hash(config.adminPassword, 12);
    await pool.query(
      'INSERT INTO admins (email, password_hash) VALUES ($1, $2)',
      [config.adminEmail, passwordHash]
    );
    console.log(`Initial admin created: ${config.adminEmail}`);
  }

  await pool.query(`
    INSERT INTO admin_roles (admin_id, role_id)
    SELECT a.id, r.id FROM admins a CROSS JOIN roles r
    WHERE a.email = $1 AND r.role_key = 'master_admin'
    ON CONFLICT DO NOTHING
  `, [config.adminEmail]);
}

export async function writeAuditLog(adminId, action, details = {}) {
  await pool.query(
    'INSERT INTO audit_logs (admin_id, action, details) VALUES ($1, $2, $3)',
    [adminId, action, JSON.stringify(details)]
  );
}

export async function getAdminAccess(adminId) {
  const { rows } = await pool.query(`
    SELECT a.id, a.email, a.display_name, a.created_at, a.last_login_at, a.is_active, a.token_version,
      COALESCE(array_agg(DISTINCT r.name) FILTER (WHERE r.id IS NOT NULL), '{}') AS roles,
      COALESCE(array_agg(DISTINCT r.role_key) FILTER (WHERE r.id IS NOT NULL), '{}') AS role_keys,
      COALESCE(array_agg(DISTINCT p.permission_key) FILTER (WHERE p.id IS NOT NULL), '{}') AS permissions
    FROM admins a
    LEFT JOIN admin_roles ar ON ar.admin_id = a.id
    LEFT JOIN roles r ON r.id = ar.role_id
    LEFT JOIN role_permissions rp ON rp.role_id = r.id
    LEFT JOIN permissions p ON p.id = rp.permission_id
    WHERE a.id = $1
    GROUP BY a.id
  `, [adminId]);
  return rows[0] || null;
}

export async function getSellerWorkspaceStatus(adminId) {
  const { rows } = await pool.query(`
    SELECT id AS seller_row_id, seller_id, seller_name, seller_domain, whatsapp_number, brand_tagline,
      COALESCE(partner_type, 'reseller') AS partner_type,
      referred_by_affiliate_id, referred_code_used, referral_reward_settled,
      expiry_date, billing_cycle, billing_amount::float AS billing_amount,
      status, status AS effective_status,
      (expiry_date - CURRENT_DATE)::int AS days_remaining,
      EXISTS(
        SELECT 1 FROM seller_subscription_payments p
        WHERE p.seller_row_id = sellers.id AND p.status = 'paid'
      ) AS has_paid_subscription
    FROM sellers
    WHERE admin_id = $1
  `, [adminId]);
  const seller = rows[0] || null;
  if (!seller) return null;
  return {
    ...seller,
    is_locked: seller.effective_status !== 'active'
  };
}

export async function getAffiliateProfile(adminId) {
  const { rows } = await pool.query(`
    SELECT id, admin_id, affiliate_code, full_name, email, whatsapp_number,
      bank_name, bank_account_number, bank_account_name,
      commission_rate::float AS commission_rate,
      referral_discount_amount::float AS referral_discount_amount,
      available_balance::float AS available_balance,
      total_earned::float AS total_earned,
      total_withdrawn::float AS total_withdrawn,
      status, created_at, updated_at
    FROM affiliates
    WHERE admin_id = $1
  `, [adminId]);
  return rows[0] || null;
}

export async function expireDueSellers() {
  await pool.query(`
    UPDATE sellers
    SET status = 'expired', access_reactivated_at = NULL, updated_at = NOW()
    WHERE status = 'active'
      AND expiry_date IS NOT NULL
      AND expiry_date < CURRENT_DATE
      AND access_override = FALSE
  `);
}
