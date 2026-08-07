/**
 * ============================================================================
 * HAND-AUTHORED to match migrations 0001–0003 — regenerate with
 * `supabase gen types typescript --local` once a local/hosted stack is
 * available and diff against this.
 * ============================================================================
 *
 * Docker (and therefore `supabase start` / `gen types --local`) is not
 * available in the authoring environment, so this file mirrors the standard
 * supabase-js `Database` shape by hand:
 *   - Tables: profiles, properties, property_members, invitations (0001)
 *   - Functions: custom_access_token_hook (0003; private.* is not exposed)
 *   - Enums: all 13 enums from data-model.md (0001)
 *
 * Any change to supabase/migrations/000{1,2,3}_*.sql MUST be reflected here.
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
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      custom_access_token_hook: {
        Args: { event: Json };
        Returns: Json;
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
