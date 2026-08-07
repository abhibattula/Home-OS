/**
 * ============================================================================
 * HAND-AUTHORED to match migrations 0001–0009 — regenerate with
 * `supabase gen types typescript --local` once a local/hosted stack is
 * available and diff against this.
 * ============================================================================
 *
 * Docker (and therefore `supabase start` / `gen types --local`) is not
 * available in the authoring environment, so this file mirrors the standard
 * supabase-js `Database` shape by hand:
 *   - Tables: profiles, properties, property_members, invitations (0001);
 *     units, rooms, leases, lease_tenants, contractors (0004); documents,
 *     appliances, warranties, maintenance_schedules, expenses, tasks (0005);
 *     extraction_jobs (0006, which also adds the leases/warranties
 *     extraction_job_id foreign keys the earlier migrations deferred);
 *     threads, thread_participants, messages, maintenance_requests (0007);
 *     notifications, push_subscriptions (0008, which also adds
 *     expenses.generated_from_id); assistant_threads, assistant_messages
 *     (0009)
 *   - Views: calendar_events (0008)
 *   - Functions: custom_access_token_hook (0003), notify_maintenance_emergency
 *     and rent_due_dates (0008); private.* is not exposed, and trigger
 *     functions are not callable over the Data API
 *   - Enums: all 13 enums from data-model.md (0001)
 *
 * Any change to supabase/migrations/000{1,2,3,4,5,6,7,8,9}_*.sql MUST be
 * reflected here. Tables are kept in the alphabetical order the generator
 * emits.
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      appliances: {
        Row: {
          id: string;
          property_id: string;
          room_id: string | null;
          unit_id: string | null;
          name: string;
          brand: string | null;
          model_number: string | null;
          serial_number: string | null;
          purchase_date: string | null;
          purchase_price_cents: number | null;
          expected_lifespan_years: number | null;
          manual_document_id: string | null;
          photo_path: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          property_id: string;
          room_id?: string | null;
          unit_id?: string | null;
          name: string;
          brand?: string | null;
          model_number?: string | null;
          serial_number?: string | null;
          purchase_date?: string | null;
          purchase_price_cents?: number | null;
          expected_lifespan_years?: number | null;
          manual_document_id?: string | null;
          photo_path?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          property_id?: string;
          room_id?: string | null;
          unit_id?: string | null;
          name?: string;
          brand?: string | null;
          model_number?: string | null;
          serial_number?: string | null;
          purchase_date?: string | null;
          purchase_price_cents?: number | null;
          expected_lifespan_years?: number | null;
          manual_document_id?: string | null;
          photo_path?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "appliances_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "appliances_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "appliances_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "appliances_manual_document_id_fkey";
            columns: ["manual_document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
        ];
      };
      assistant_messages: {
        Row: {
          // Supplied by the app (crypto.randomUUID on both ends of the chat),
          // never defaulted — persistence is an upsert on this key.
          id: string;
          thread_id: string;
          ordinal: number;
          role: string;
          parts: Json;
          created_at: string;
        };
        Insert: {
          id: string;
          thread_id: string;
          ordinal: number;
          role: string;
          parts?: Json;
          created_at?: string;
        };
        Update: {
          id?: string;
          thread_id?: string;
          ordinal?: number;
          role?: string;
          parts?: Json;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "assistant_messages_thread_id_fkey";
            columns: ["thread_id"];
            isOneToOne: false;
            referencedRelation: "assistant_threads";
            referencedColumns: ["id"];
          },
        ];
      };
      assistant_threads: {
        Row: {
          id: string;
          user_id: string;
          title: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          title?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        // End users are narrowed to `title` by guard_assistant_thread_update
        // (0009); `updated_at` is the touch trigger's.
        Update: {
          id?: string;
          user_id?: string;
          title?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "assistant_threads_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      contractors: {
        Row: {
          id: string;
          owner_id: string;
          name: string;
          trade: string | null;
          phone: string | null;
          email: string | null;
          notes: string | null;
          linked_user_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          owner_id: string;
          name: string;
          trade?: string | null;
          phone?: string | null;
          email?: string | null;
          notes?: string | null;
          linked_user_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          owner_id?: string;
          name?: string;
          trade?: string | null;
          phone?: string | null;
          email?: string | null;
          notes?: string | null;
          linked_user_id?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "contractors_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "contractors_linked_user_id_fkey";
            columns: ["linked_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      documents: {
        Row: {
          id: string;
          property_id: string;
          uploaded_by: string;
          title: string;
          category: Database["public"]["Enums"]["doc_category"];
          storage_path: string;
          mime_type: string | null;
          size_bytes: number | null;
          ai_summary: string | null;
          extracted_text: string | null;
          shared_with_tenants: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          property_id: string;
          uploaded_by: string;
          title: string;
          category?: Database["public"]["Enums"]["doc_category"];
          storage_path: string;
          mime_type?: string | null;
          size_bytes?: number | null;
          ai_summary?: string | null;
          extracted_text?: string | null;
          shared_with_tenants?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          property_id?: string;
          uploaded_by?: string;
          title?: string;
          category?: Database["public"]["Enums"]["doc_category"];
          storage_path?: string;
          mime_type?: string | null;
          size_bytes?: number | null;
          ai_summary?: string | null;
          extracted_text?: string | null;
          shared_with_tenants?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "documents_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "documents_uploaded_by_fkey";
            columns: ["uploaded_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      expenses: {
        Row: {
          id: string;
          property_id: string;
          unit_id: string | null;
          kind: Database["public"]["Enums"]["txn_kind"];
          category: string;
          amount_cents: number;
          incurred_on: string;
          vendor: string | null;
          description: string | null;
          receipt_document_id: string | null;
          recurrence: Database["public"]["Enums"]["recurrence"];
          next_occurs_on: string | null;
          // 0008 — provenance for an occurrence the daily cron materialized
          // from a recurring template (null for anything a human entered).
          generated_from_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          property_id: string;
          unit_id?: string | null;
          kind?: Database["public"]["Enums"]["txn_kind"];
          category: string;
          amount_cents: number;
          incurred_on: string;
          vendor?: string | null;
          description?: string | null;
          receipt_document_id?: string | null;
          recurrence?: Database["public"]["Enums"]["recurrence"];
          next_occurs_on?: string | null;
          generated_from_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          property_id?: string;
          unit_id?: string | null;
          kind?: Database["public"]["Enums"]["txn_kind"];
          category?: string;
          amount_cents?: number;
          incurred_on?: string;
          vendor?: string | null;
          description?: string | null;
          receipt_document_id?: string | null;
          recurrence?: Database["public"]["Enums"]["recurrence"];
          next_occurs_on?: string | null;
          generated_from_id?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "expenses_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expenses_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expenses_receipt_document_id_fkey";
            columns: ["receipt_document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expenses_generated_from_id_fkey";
            columns: ["generated_from_id"];
            isOneToOne: false;
            referencedRelation: "expenses";
            referencedColumns: ["id"];
          },
        ];
      };
      extraction_jobs: {
        Row: {
          id: string;
          document_id: string;
          job_type: Database["public"]["Enums"]["job_type"];
          status: Database["public"]["Enums"]["job_status"];
          model: string | null;
          attempt_count: number;
          error: string | null;
          result: Json | null;
          started_at: string | null;
          finished_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          document_id: string;
          job_type: Database["public"]["Enums"]["job_type"];
          status?: Database["public"]["Enums"]["job_status"];
          model?: string | null;
          attempt_count?: number;
          error?: string | null;
          result?: Json | null;
          started_at?: string | null;
          finished_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          document_id?: string;
          job_type?: Database["public"]["Enums"]["job_type"];
          status?: Database["public"]["Enums"]["job_status"];
          model?: string | null;
          attempt_count?: number;
          error?: string | null;
          result?: Json | null;
          started_at?: string | null;
          finished_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "extraction_jobs_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
        ];
      };
      invitations: {
        Row: {
          id: string;
          property_id: string;
          email: string;
          role: Database["public"]["Enums"]["member_role"];
          unit_id: string | null;
          token: string;
          expires_at: string;
          accepted_by: string | null;
          accepted_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          property_id: string;
          email: string;
          role: Database["public"]["Enums"]["member_role"];
          unit_id?: string | null;
          token: string;
          expires_at: string;
          accepted_by?: string | null;
          accepted_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          property_id?: string;
          email?: string;
          role?: Database["public"]["Enums"]["member_role"];
          unit_id?: string | null;
          token?: string;
          expires_at?: string;
          accepted_by?: string | null;
          accepted_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "invitations_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "invitations_accepted_by_fkey";
            columns: ["accepted_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "invitations_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
        ];
      };
      lease_tenants: {
        Row: {
          id: string;
          lease_id: string;
          profile_id: string | null;
          display_name: string;
          email: string | null;
          is_primary: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          lease_id: string;
          profile_id?: string | null;
          display_name: string;
          email?: string | null;
          is_primary?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          lease_id?: string;
          profile_id?: string | null;
          display_name?: string;
          email?: string | null;
          is_primary?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "lease_tenants_lease_id_fkey";
            columns: ["lease_id"];
            isOneToOne: false;
            referencedRelation: "leases";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "lease_tenants_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      leases: {
        Row: {
          id: string;
          property_id: string;
          unit_id: string;
          status: Database["public"]["Enums"]["lease_status"];
          start_date: string;
          end_date: string;
          rent_amount_cents: number;
          rent_due_day: number;
          deposit_cents: number;
          late_fee_cents: number;
          late_fee_grace_days: number;
          notice_period_days: number;
          policies: Json;
          document_id: string | null;
          extraction_job_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          property_id: string;
          unit_id: string;
          status?: Database["public"]["Enums"]["lease_status"];
          start_date: string;
          end_date: string;
          rent_amount_cents: number;
          rent_due_day?: number;
          deposit_cents?: number;
          late_fee_cents?: number;
          late_fee_grace_days?: number;
          notice_period_days?: number;
          policies?: Json;
          document_id?: string | null;
          extraction_job_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          property_id?: string;
          unit_id?: string;
          status?: Database["public"]["Enums"]["lease_status"];
          start_date?: string;
          end_date?: string;
          rent_amount_cents?: number;
          rent_due_day?: number;
          deposit_cents?: number;
          late_fee_cents?: number;
          late_fee_grace_days?: number;
          notice_period_days?: number;
          policies?: Json;
          document_id?: string | null;
          extraction_job_id?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "leases_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "leases_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "leases_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "leases_extraction_job_id_fkey";
            columns: ["extraction_job_id"];
            isOneToOne: false;
            referencedRelation: "extraction_jobs";
            referencedColumns: ["id"];
          },
        ];
      };
      maintenance_requests: {
        Row: {
          id: string;
          property_id: string;
          unit_id: string | null;
          room_id: string | null;
          created_by: string;
          assigned_member_id: string | null;
          assigned_contractor_id: string | null;
          thread_id: string;
          title: string;
          description: string;
          status: Database["public"]["Enums"]["request_status"];
          priority: Database["public"]["Enums"]["priority"];
          category: Database["public"]["Enums"]["request_category"];
          ai_triage: Json | null;
          photos: string[];
          completed_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          property_id: string;
          unit_id?: string | null;
          room_id?: string | null;
          created_by: string;
          assigned_member_id?: string | null;
          assigned_contractor_id?: string | null;
          // Supplied by the ensure_maintenance_request_thread trigger when the
          // caller omits it — which is every app-level insert (0007).
          thread_id?: string;
          title: string;
          description?: string;
          status?: Database["public"]["Enums"]["request_status"];
          priority?: Database["public"]["Enums"]["priority"];
          category?: Database["public"]["Enums"]["request_category"];
          ai_triage?: Json | null;
          photos?: string[];
          completed_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          property_id?: string;
          unit_id?: string | null;
          room_id?: string | null;
          created_by?: string;
          assigned_member_id?: string | null;
          assigned_contractor_id?: string | null;
          thread_id?: string;
          title?: string;
          description?: string;
          status?: Database["public"]["Enums"]["request_status"];
          priority?: Database["public"]["Enums"]["priority"];
          category?: Database["public"]["Enums"]["request_category"];
          ai_triage?: Json | null;
          photos?: string[];
          completed_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "maintenance_requests_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "maintenance_requests_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "maintenance_requests_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "maintenance_requests_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "maintenance_requests_assigned_member_id_fkey";
            columns: ["assigned_member_id"];
            isOneToOne: false;
            referencedRelation: "property_members";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "maintenance_requests_assigned_contractor_id_fkey";
            columns: ["assigned_contractor_id"];
            isOneToOne: false;
            referencedRelation: "contractors";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "maintenance_requests_thread_id_fkey";
            columns: ["thread_id"];
            isOneToOne: false;
            referencedRelation: "threads";
            referencedColumns: ["id"];
          },
        ];
      };
      maintenance_schedules: {
        Row: {
          id: string;
          property_id: string;
          appliance_id: string | null;
          title: string;
          recurrence: Database["public"]["Enums"]["recurrence"];
          next_due_on: string;
          last_completed_on: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          property_id: string;
          appliance_id?: string | null;
          title: string;
          recurrence?: Database["public"]["Enums"]["recurrence"];
          next_due_on: string;
          last_completed_on?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          property_id?: string;
          appliance_id?: string | null;
          title?: string;
          recurrence?: Database["public"]["Enums"]["recurrence"];
          next_due_on?: string;
          last_completed_on?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "maintenance_schedules_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "maintenance_schedules_appliance_id_fkey";
            columns: ["appliance_id"];
            isOneToOne: false;
            referencedRelation: "appliances";
            referencedColumns: ["id"];
          },
        ];
      };
      messages: {
        Row: {
          id: string;
          thread_id: string;
          sender_id: string;
          body: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          thread_id: string;
          sender_id: string;
          body: string;
          created_at?: string;
        };
        // No UPDATE or DELETE policy backs this table (0007) — a sent message
        // is a record. The type is kept for the service role.
        Update: {
          id?: string;
          thread_id?: string;
          sender_id?: string;
          body?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "messages_thread_id_fkey";
            columns: ["thread_id"];
            isOneToOne: false;
            referencedRelation: "threads";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "messages_sender_id_fkey";
            columns: ["sender_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      notifications: {
        Row: {
          id: string;
          user_id: string;
          property_id: string | null;
          type: string;
          title: string;
          body: string | null;
          link_path: string | null;
          read_at: string | null;
          email_sent_at: string | null;
          dedupe_key: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          property_id?: string | null;
          type: string;
          title: string;
          body?: string | null;
          link_path?: string | null;
          read_at?: string | null;
          email_sent_at?: string | null;
          dedupe_key?: string | null;
          created_at?: string;
        };
        // End users are narrowed to read_at by
        // notifications_guard_self_update (0008); the rest is the fan-out's.
        Update: {
          id?: string;
          user_id?: string;
          property_id?: string | null;
          type?: string;
          title?: string;
          body?: string | null;
          link_path?: string | null;
          read_at?: string | null;
          email_sent_at?: string | null;
          dedupe_key?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notifications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notifications_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          id: string;
          full_name: string | null;
          email: string | null;
          phone: string | null;
          avatar_url: string | null;
          is_demo: boolean;
          created_at: string;
        };
        Insert: {
          id: string;
          full_name?: string | null;
          email?: string | null;
          phone?: string | null;
          avatar_url?: string | null;
          is_demo?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          full_name?: string | null;
          email?: string | null;
          phone?: string | null;
          avatar_url?: string | null;
          is_demo?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      properties: {
        Row: {
          id: string;
          created_by: string;
          name: string;
          mode: Database["public"]["Enums"]["property_mode"];
          address_line1: string | null;
          address_line2: string | null;
          city: string | null;
          state: string | null;
          postal_code: string | null;
          cover_photo_path: string | null;
          is_demo: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          created_by: string;
          name: string;
          mode: Database["public"]["Enums"]["property_mode"];
          address_line1?: string | null;
          address_line2?: string | null;
          city?: string | null;
          state?: string | null;
          postal_code?: string | null;
          cover_photo_path?: string | null;
          is_demo?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          created_by?: string;
          name?: string;
          mode?: Database["public"]["Enums"]["property_mode"];
          address_line1?: string | null;
          address_line2?: string | null;
          city?: string | null;
          state?: string | null;
          postal_code?: string | null;
          cover_photo_path?: string | null;
          is_demo?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "properties_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      property_members: {
        Row: {
          id: string;
          property_id: string;
          user_id: string;
          role: Database["public"]["Enums"]["member_role"];
          unit_id: string | null;
          status: Database["public"]["Enums"]["member_status"];
          invited_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          property_id: string;
          user_id: string;
          role: Database["public"]["Enums"]["member_role"];
          unit_id?: string | null;
          status?: Database["public"]["Enums"]["member_status"];
          invited_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          property_id?: string;
          user_id?: string;
          role?: Database["public"]["Enums"]["member_role"];
          unit_id?: string | null;
          status?: Database["public"]["Enums"]["member_status"];
          invited_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "property_members_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "property_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "property_members_invited_by_fkey";
            columns: ["invited_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "property_members_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
        ];
      };
      push_subscriptions: {
        Row: {
          id: string;
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          user_agent: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          user_agent?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          endpoint?: string;
          p256dh?: string;
          auth?: string;
          user_agent?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      rooms: {
        Row: {
          id: string;
          property_id: string;
          name: string;
          room_type: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          property_id: string;
          name: string;
          room_type?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          property_id?: string;
          name?: string;
          room_type?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "rooms_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      tasks: {
        Row: {
          id: string;
          property_id: string | null;
          created_by: string;
          assigned_to: string | null;
          title: string;
          notes: string | null;
          due_on: string | null;
          completed_at: string | null;
          recurrence: Database["public"]["Enums"]["recurrence"];
          source: string;
          source_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          property_id?: string | null;
          created_by: string;
          assigned_to?: string | null;
          title: string;
          notes?: string | null;
          due_on?: string | null;
          completed_at?: string | null;
          recurrence?: Database["public"]["Enums"]["recurrence"];
          source?: string;
          source_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          property_id?: string | null;
          created_by?: string;
          assigned_to?: string | null;
          title?: string;
          notes?: string | null;
          due_on?: string | null;
          completed_at?: string | null;
          recurrence?: Database["public"]["Enums"]["recurrence"];
          source?: string;
          source_id?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "tasks_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_assigned_to_fkey";
            columns: ["assigned_to"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      thread_participants: {
        Row: {
          thread_id: string;
          user_id: string;
          last_read_at: string | null;
          created_at: string;
        };
        Insert: {
          thread_id: string;
          user_id: string;
          last_read_at?: string | null;
          created_at?: string;
        };
        Update: {
          thread_id?: string;
          user_id?: string;
          last_read_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "thread_participants_thread_id_fkey";
            columns: ["thread_id"];
            isOneToOne: false;
            referencedRelation: "threads";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "thread_participants_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      threads: {
        Row: {
          id: string;
          property_id: string;
          kind: Database["public"]["Enums"]["thread_kind"];
          title: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          property_id: string;
          kind?: Database["public"]["Enums"]["thread_kind"];
          title?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          property_id?: string;
          kind?: Database["public"]["Enums"]["thread_kind"];
          title?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "threads_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      units: {
        Row: {
          id: string;
          property_id: string;
          name: string;
          bedrooms: number | null;
          bathrooms: number | null;
          sqft: number | null;
          market_rent_cents: number | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          property_id: string;
          name: string;
          bedrooms?: number | null;
          bathrooms?: number | null;
          sqft?: number | null;
          market_rent_cents?: number | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          property_id?: string;
          name?: string;
          bedrooms?: number | null;
          bathrooms?: number | null;
          sqft?: number | null;
          market_rent_cents?: number | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "units_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      warranties: {
        Row: {
          id: string;
          appliance_id: string;
          provider: string;
          policy_number: string | null;
          starts_on: string | null;
          expires_on: string | null;
          coverage: Json;
          document_id: string | null;
          extraction_job_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          appliance_id: string;
          provider: string;
          policy_number?: string | null;
          starts_on?: string | null;
          expires_on?: string | null;
          coverage?: Json;
          document_id?: string | null;
          extraction_job_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          appliance_id?: string;
          provider?: string;
          policy_number?: string | null;
          starts_on?: string | null;
          expires_on?: string | null;
          coverage?: Json;
          document_id?: string | null;
          extraction_job_id?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "warranties_appliance_id_fkey";
            columns: ["appliance_id"];
            isOneToOne: false;
            referencedRelation: "appliances";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "warranties_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "warranties_extraction_job_id_fkey";
            columns: ["extraction_job_id"];
            isOneToOne: false;
            referencedRelation: "extraction_jobs";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      /**
       * 0008 — everything with a date, as one relation. Every column is
       * nullable here because that is what the generator emits for a view:
       * Postgres does not carry NOT NULL through a UNION, so nothing may be
       * assumed non-null on the read side even though `source`, `title`,
       * `date` and `kind` always are in practice.
       */
      calendar_events: {
        Row: {
          source: string | null;
          source_id: string | null;
          property_id: string | null;
          title: string | null;
          date: string | null;
          kind: string | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      custom_access_token_hook: {
        Args: { event: Json };
        Returns: Json;
      };
      /**
       * 0008 — the emergency fan-out the maintenance triage calls. Returns the
       * ids of the users newly notified; the caller supplies only the request
       * id (see the function's own comment for why).
       */
      notify_maintenance_emergency: {
        Args: { p_request_id: string };
        Returns: string[];
      };
      /**
       * 0008 — rent due dates for one lease inside a window. The daily cron
       * uses the TypeScript twin (lib/utils/schedule.ts) rather than this;
       * `calendar_events` uses this. Change them together.
       */
      rent_due_dates: {
        Args: {
          p_start_date: string;
          p_end_date: string;
          p_rent_due_day: number;
          p_from: string;
          p_to: string;
        };
        Returns: string[];
      };
    };
    Enums: {
      doc_category:
        | "lease"
        | "warranty"
        | "manual"
        | "insurance"
        | "receipt"
        | "tax"
        | "photo"
        | "other";
      job_status: "queued" | "processing" | "succeeded" | "failed";
      job_type: "lease_extraction" | "warranty_extraction" | "doc_summary";
      lease_status: "draft" | "active" | "ended" | "renewed";
      member_role: "owner" | "manager" | "tenant" | "family" | "contractor";
      member_status: "invited" | "active" | "removed";
      priority: "low" | "medium" | "high" | "urgent";
      property_mode: "home" | "rental";
      recurrence: "none" | "weekly" | "monthly" | "quarterly" | "yearly";
      request_category:
        | "plumbing"
        | "electrical"
        | "hvac"
        | "appliance"
        | "structural"
        | "pest"
        | "landscaping"
        | "safety"
        | "other";
      request_status:
        | "open"
        | "assigned"
        | "in_progress"
        | "completed"
        | "cancelled";
      thread_kind: "property" | "maintenance" | "direct";
      txn_kind: "expense" | "income";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

/**
 * Runtime mirrors of the DB enums (same shape the Supabase type generator
 * emits). lib/validators/common.ts builds its Zod enums from these so the
 * validators can never drift from the schema without a type error here.
 */
export const Constants = {
  public: {
    Enums: {
      doc_category: [
        "lease",
        "warranty",
        "manual",
        "insurance",
        "receipt",
        "tax",
        "photo",
        "other",
      ],
      job_status: ["queued", "processing", "succeeded", "failed"],
      job_type: ["lease_extraction", "warranty_extraction", "doc_summary"],
      lease_status: ["draft", "active", "ended", "renewed"],
      member_role: ["owner", "manager", "tenant", "family", "contractor"],
      member_status: ["invited", "active", "removed"],
      priority: ["low", "medium", "high", "urgent"],
      property_mode: ["home", "rental"],
      recurrence: ["none", "weekly", "monthly", "quarterly", "yearly"],
      request_category: [
        "plumbing",
        "electrical",
        "hvac",
        "appliance",
        "structural",
        "pest",
        "landscaping",
        "safety",
        "other",
      ],
      request_status: [
        "open",
        "assigned",
        "in_progress",
        "completed",
        "cancelled",
      ],
      thread_kind: ["property", "maintenance", "direct"],
      txn_kind: ["expense", "income"],
    },
  },
} as const;
