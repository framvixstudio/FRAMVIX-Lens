export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  private: {
    Tables: {
      event_face_index_consents: {
        Row: {
          accepted_at: string | null
          actor_id: string
          created_at: string
          event_id: string
          id: string
          notice_version: string
          owner_id: string
          revoked_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          actor_id: string
          created_at?: string
          event_id: string
          id?: string
          notice_version: string
          owner_id: string
          revoked_at?: string | null
          updated_at?: string
        }
        Update: {
          accepted_at?: string | null
          actor_id?: string
          created_at?: string
          event_id?: string
          id?: string
          notice_version?: string
          owner_id?: string
          revoked_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      face_embeddings: {
        Row: {
          created_at: string
          embedding: NonNullable<Json>
          event_id: string
          face_index: number
          id: string
          media_asset_id: string
          model_name: string
          model_version: string
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          embedding: NonNullable<Json>
          event_id: string
          face_index?: number
          id?: string
          media_asset_id: string
          model_name: string
          model_version: string
          owner_id: string
        }
        Update: {
          created_at?: string
          embedding?: NonNullable<Json>
          event_id?: string
          face_index?: number
          id?: string
          media_asset_id?: string
          model_name?: string
          model_version?: string
          owner_id?: string
        }
        Relationships: []
      }
      gallery_access_tokens: {
        Row: {
          access_type: string
          created_at: string
          created_by: string
          event_id: string
          expires_at: string | null
          guest_access_id: string | null
          id: string
          label: string | null
          last_used_at: string | null
          owner_id: string
          revoked_at: string | null
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          access_type: string
          created_at?: string
          created_by: string
          event_id: string
          expires_at?: string | null
          guest_access_id?: string | null
          id?: string
          label?: string | null
          last_used_at?: string | null
          owner_id: string
          revoked_at?: string | null
          token_hash: string
        }
        Update: {
          access_type?: string
          created_at?: string
          created_by?: string
          event_id?: string
          expires_at?: string | null
          guest_access_id?: string | null
          id?: string
          label?: string | null
          last_used_at?: string | null
          owner_id?: string
          revoked_at?: string | null
          token_hash?: string
        }
        Relationships: []
      }
      guest_face_search_matches: {
        Row: {
          access_token_id: string
          event_id: string
          expires_at: string
          guest_session_hash: string
          id: string
          match_distance: number
          matched_at: string
          media_asset_id: string
        }
        ComputedFields: never
        Insert: {
          access_token_id: string
          event_id: string
          expires_at?: string
          guest_session_hash: string
          id?: string
          match_distance: number
          matched_at?: string
          media_asset_id: string
        }
        Update: {
          access_token_id?: string
          event_id?: string
          expires_at?: string
          guest_session_hash?: string
          id?: string
          match_distance?: number
          matched_at?: string
          media_asset_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "guest_face_search_matches_event_id_access_token_id_fkey"
            columns: ["event_id", "access_token_id"]
            isOneToOne: false
            referencedRelation: "gallery_access_tokens"
            referencedColumns: ["event_id", "id"]
          },
        ]
      }
      guest_search_attempts: {
        Row: {
          access_token_id: string
          created_at: string
          guest_session_hash: string
          id: string
        }
        ComputedFields: never
        Insert: {
          access_token_id: string
          created_at?: string
          guest_session_hash: string
          id?: string
        }
        Update: {
          access_token_id?: string
          created_at?: string
          guest_session_hash?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "guest_search_attempts_access_token_id_fkey"
            columns: ["access_token_id"]
            isOneToOne: false
            referencedRelation: "gallery_access_tokens"
            referencedColumns: ["id"]
          },
        ]
      }
      guest_search_consents: {
        Row: {
          accepted_at: string
          access_token_id: string
          event_id: string
          guest_session_hash: string
          id: string
          notice_version: string
          owner_id: string
          revoked_at: string | null
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string
          access_token_id: string
          event_id: string
          guest_session_hash: string
          id?: string
          notice_version: string
          owner_id: string
          revoked_at?: string | null
        }
        Update: {
          accepted_at?: string
          access_token_id?: string
          event_id?: string
          guest_session_hash?: string
          id?: string
          notice_version?: string
          owner_id?: string
          revoked_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "guest_search_consents_event_id_access_token_id_fkey"
            columns: ["event_id", "access_token_id"]
            isOneToOne: false
            referencedRelation: "gallery_access_tokens"
            referencedColumns: ["event_id", "id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      lens_can_edit_studio: { Args: { studio_owner: string }; Returns: boolean }
      lens_has_studio_access: {
        Args: { studio_owner: string }
        Returns: boolean
      }
      lens_is_studio_admin: { Args: { studio_owner: string }; Returns: boolean }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      activity_events: {
        Row: {
          action: string
          actor_label: string
          actor_user_id: string | null
          created_at: string
          details: string | null
          event_id: string | null
          id: string
          metadata: NonNullable<Json>
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_label?: string
          actor_user_id?: string | null
          created_at?: string
          details?: string | null
          event_id?: string | null
          id?: string
          metadata?: NonNullable<Json>
          owner_id: string
        }
        Update: {
          action?: string
          actor_label?: string
          actor_user_id?: string | null
          created_at?: string
          details?: string | null
          event_id?: string | null
          id?: string
          metadata?: NonNullable<Json>
          owner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "activity_events_owner_id_event_id_fkey"
            columns: ["owner_id", "event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["owner_id", "id"]
          },
        ]
      }
      client_favorites: {
        Row: {
          access_token_id: string
          created_at: string
          event_id: string
          id: string
          media_asset_id: string
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          access_token_id: string
          created_at?: string
          event_id: string
          id?: string
          media_asset_id: string
          owner_id: string
        }
        Update: {
          access_token_id?: string
          created_at?: string
          event_id?: string
          id?: string
          media_asset_id?: string
          owner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_favorites_event_id_media_asset_id_fkey"
            columns: ["event_id", "media_asset_id"]
            isOneToOne: false
            referencedRelation: "media_assets"
            referencedColumns: ["event_id", "id"]
          },
          {
            foreignKeyName: "client_favorites_owner_id_event_id_fkey"
            columns: ["owner_id", "event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["owner_id", "id"]
          },
        ]
      }
      client_selections: {
        Row: {
          access_token_id: string
          event_id: string
          id: string
          media_asset_id: string
          note: string | null
          owner_id: string
          selected_at: string
          selection_phase: string
        }
        ComputedFields: never
        Insert: {
          access_token_id: string
          event_id: string
          id?: string
          media_asset_id: string
          note?: string | null
          owner_id: string
          selected_at?: string
          selection_phase?: string
        }
        Update: {
          access_token_id?: string
          event_id?: string
          id?: string
          media_asset_id?: string
          note?: string | null
          owner_id?: string
          selected_at?: string
          selection_phase?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_selections_event_id_media_asset_id_fkey"
            columns: ["event_id", "media_asset_id"]
            isOneToOne: false
            referencedRelation: "media_assets"
            referencedColumns: ["event_id", "id"]
          },
          {
            foreignKeyName: "client_selections_owner_id_event_id_fkey"
            columns: ["owner_id", "event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["owner_id", "id"]
          },
        ]
      }
      event_folders: {
        Row: {
          color: string
          created_at: string
          description: string | null
          event_id: string
          id: string
          name: string
          owner_id: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          color?: string
          created_at?: string
          description?: string | null
          event_id: string
          id?: string
          name: string
          owner_id: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          color?: string
          created_at?: string
          description?: string | null
          event_id?: string
          id?: string
          name?: string
          owner_id?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_folders_owner_id_event_id_fkey"
            columns: ["owner_id", "event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["owner_id", "id"]
          },
        ]
      }
      event_guest_access: {
        Row: {
          access_mode: string
          admin_access: boolean
          all_photos_allowed: boolean
          blocked: boolean
          created_at: string
          device_label: string | null
          download_allowed: boolean
          email: string | null
          event_id: string
          guest_name: string
          guest_profile_id: string | null
          id: string
          last_seen_at: string | null
          mobile: string | null
          owner_id: string
          registered_at: string
          role: string
          screenshot_allowed: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          access_mode?: string
          admin_access?: boolean
          all_photos_allowed?: boolean
          blocked?: boolean
          created_at?: string
          device_label?: string | null
          download_allowed?: boolean
          email?: string | null
          event_id: string
          guest_name: string
          guest_profile_id?: string | null
          id?: string
          last_seen_at?: string | null
          mobile?: string | null
          owner_id: string
          registered_at?: string
          role?: string
          screenshot_allowed?: boolean
          updated_at?: string
        }
        Update: {
          access_mode?: string
          admin_access?: boolean
          all_photos_allowed?: boolean
          blocked?: boolean
          created_at?: string
          device_label?: string | null
          download_allowed?: boolean
          email?: string | null
          event_id?: string
          guest_name?: string
          guest_profile_id?: string | null
          id?: string
          last_seen_at?: string | null
          mobile?: string | null
          owner_id?: string
          registered_at?: string
          role?: string
          screenshot_allowed?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_guest_access_owner_id_event_id_fkey"
            columns: ["owner_id", "event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["owner_id", "id"]
          },
          {
            foreignKeyName: "event_guest_access_owner_id_guest_profile_id_fkey"
            columns: ["owner_id", "guest_profile_id"]
            isOneToOne: false
            referencedRelation: "guest_profiles"
            referencedColumns: ["owner_id", "id"]
          },
        ]
      }
      events: {
        Row: {
          auto_archive_days: number
          client_downloads_enabled: boolean
          client_email: string | null
          client_gallery_enabled: boolean
          client_name: string | null
          client_phone: string | null
          cover_media_id: string | null
          created_at: string
          custom_settings: NonNullable<Json>
          description: string | null
          download_count: number
          download_mode: string
          download_password_enabled: boolean
          event_code: string | null
          event_date: string | null
          event_type: string
          gallery_design: NonNullable<Json>
          gallery_views: number
          guest_discovery_enabled: boolean
          guest_downloads_enabled: boolean
          guest_registration_required: boolean
          guest_require_email: boolean
          guest_require_name: boolean
          guest_require_phone: boolean
          guest_searches: number
          id: string
          instagram_follow_required: boolean
          max_photo_selection: number
          owner_id: string
          published: boolean
          screenshot_watermark: boolean
          selection_deadline: string | null
          selection_locked_at: string | null
          selection_phase: string
          show_in_live_app: boolean
          slug: string
          status: string
          studio_notes: string | null
          title: string
          updated_at: string
          venue: string | null
          welcome_message: string | null
        }
        ComputedFields: never
        Insert: {
          auto_archive_days?: number
          client_downloads_enabled?: boolean
          client_email?: string | null
          client_gallery_enabled?: boolean
          client_name?: string | null
          client_phone?: string | null
          cover_media_id?: string | null
          created_at?: string
          custom_settings?: NonNullable<Json>
          description?: string | null
          download_count?: number
          download_mode?: string
          download_password_enabled?: boolean
          event_code?: string | null
          event_date?: string | null
          event_type?: string
          gallery_design?: NonNullable<Json>
          gallery_views?: number
          guest_discovery_enabled?: boolean
          guest_downloads_enabled?: boolean
          guest_registration_required?: boolean
          guest_require_email?: boolean
          guest_require_name?: boolean
          guest_require_phone?: boolean
          guest_searches?: number
          id?: string
          instagram_follow_required?: boolean
          max_photo_selection?: number
          owner_id: string
          published?: boolean
          screenshot_watermark?: boolean
          selection_deadline?: string | null
          selection_locked_at?: string | null
          selection_phase?: string
          show_in_live_app?: boolean
          slug: string
          status?: string
          studio_notes?: string | null
          title: string
          updated_at?: string
          venue?: string | null
          welcome_message?: string | null
        }
        Update: {
          auto_archive_days?: number
          client_downloads_enabled?: boolean
          client_email?: string | null
          client_gallery_enabled?: boolean
          client_name?: string | null
          client_phone?: string | null
          cover_media_id?: string | null
          created_at?: string
          custom_settings?: NonNullable<Json>
          description?: string | null
          download_count?: number
          download_mode?: string
          download_password_enabled?: boolean
          event_code?: string | null
          event_date?: string | null
          event_type?: string
          gallery_design?: NonNullable<Json>
          gallery_views?: number
          guest_discovery_enabled?: boolean
          guest_downloads_enabled?: boolean
          guest_registration_required?: boolean
          guest_require_email?: boolean
          guest_require_name?: boolean
          guest_require_phone?: boolean
          guest_searches?: number
          id?: string
          instagram_follow_required?: boolean
          max_photo_selection?: number
          owner_id?: string
          published?: boolean
          screenshot_watermark?: boolean
          selection_deadline?: string | null
          selection_locked_at?: string | null
          selection_phase?: string
          show_in_live_app?: boolean
          slug?: string
          status?: string
          studio_notes?: string | null
          title?: string
          updated_at?: string
          venue?: string | null
          welcome_message?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "events_cover_media_fk"
            columns: ["id", "cover_media_id"]
            isOneToOne: false
            referencedRelation: "media_assets"
            referencedColumns: ["event_id", "id"]
          },
        ]
      }
      guest_favorites: {
        Row: {
          access_token_id: string
          created_at: string
          event_id: string
          id: string
          media_asset_id: string
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          access_token_id: string
          created_at?: string
          event_id: string
          id?: string
          media_asset_id: string
          owner_id: string
        }
        Update: {
          access_token_id?: string
          created_at?: string
          event_id?: string
          id?: string
          media_asset_id?: string
          owner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "guest_favorites_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guest_favorites_event_id_media_asset_id_fkey"
            columns: ["event_id", "media_asset_id"]
            isOneToOne: false
            referencedRelation: "media_assets"
            referencedColumns: ["event_id", "id"]
          },
          {
            foreignKeyName: "guest_favorites_owner_id_event_id_fkey"
            columns: ["owner_id", "event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["owner_id", "id"]
          },
        ]
      }
      guest_profiles: {
        Row: {
          created_at: string
          email: string | null
          full_name: string
          id: string
          mobile: string | null
          owner_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string | null
          full_name: string
          id?: string
          mobile?: string | null
          owner_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string | null
          full_name?: string
          id?: string
          mobile?: string | null
          owner_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      media_assets: {
        Row: {
          checksum_sha256: string | null
          created_at: string
          drive_file_id: string | null
          drive_original_path: string | null
          duration_seconds: number | null
          event_id: string
          file_name: string
          file_size_bytes: number
          folder_id: string | null
          height: number | null
          id: string
          is_hidden: boolean
          media_type: string
          mime_type: string
          owner_id: string
          preview_bucket: string | null
          preview_path: string | null
          processing_error: string | null
          processing_status: string
          sort_order: number
          storage_provider: string
          thumbnail_bucket: string | null
          thumbnail_path: string | null
          updated_at: string
          uploaded_at: string
          uploaded_by: string | null
          width: number | null
        }
        ComputedFields: never
        Insert: {
          checksum_sha256?: string | null
          created_at?: string
          drive_file_id?: string | null
          drive_original_path?: string | null
          duration_seconds?: number | null
          event_id: string
          file_name: string
          file_size_bytes?: number
          folder_id?: string | null
          height?: number | null
          id?: string
          is_hidden?: boolean
          media_type: string
          mime_type: string
          owner_id: string
          preview_bucket?: string | null
          preview_path?: string | null
          processing_error?: string | null
          processing_status?: string
          sort_order?: number
          storage_provider?: string
          thumbnail_bucket?: string | null
          thumbnail_path?: string | null
          updated_at?: string
          uploaded_at?: string
          uploaded_by?: string | null
          width?: number | null
        }
        Update: {
          checksum_sha256?: string | null
          created_at?: string
          drive_file_id?: string | null
          drive_original_path?: string | null
          duration_seconds?: number | null
          event_id?: string
          file_name?: string
          file_size_bytes?: number
          folder_id?: string | null
          height?: number | null
          id?: string
          is_hidden?: boolean
          media_type?: string
          mime_type?: string
          owner_id?: string
          preview_bucket?: string | null
          preview_path?: string | null
          processing_error?: string | null
          processing_status?: string
          sort_order?: number
          storage_provider?: string
          thumbnail_bucket?: string | null
          thumbnail_path?: string | null
          updated_at?: string
          uploaded_at?: string
          uploaded_by?: string | null
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "media_assets_event_id_folder_id_fkey"
            columns: ["event_id", "folder_id"]
            isOneToOne: false
            referencedRelation: "event_folders"
            referencedColumns: ["event_id", "id"]
          },
          {
            foreignKeyName: "media_assets_owner_id_event_id_fkey"
            columns: ["owner_id", "event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["owner_id", "id"]
          },
        ]
      }
      media_jobs: {
        Row: {
          attempts: number
          completed_at: string | null
          created_at: string
          error_message: string | null
          event_id: string
          id: string
          job_type: string
          media_asset_id: string | null
          owner_id: string
          payload: NonNullable<Json>
          progress_percent: number
          started_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          event_id: string
          id?: string
          job_type: string
          media_asset_id?: string | null
          owner_id: string
          payload?: NonNullable<Json>
          progress_percent?: number
          started_at?: string | null
          status?: string
        }
        Update: {
          attempts?: number
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          event_id?: string
          id?: string
          job_type?: string
          media_asset_id?: string | null
          owner_id?: string
          payload?: NonNullable<Json>
          progress_percent?: number
          started_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "media_jobs_event_id_media_asset_id_fkey"
            columns: ["event_id", "media_asset_id"]
            isOneToOne: false
            referencedRelation: "media_assets"
            referencedColumns: ["event_id", "id"]
          },
          {
            foreignKeyName: "media_jobs_owner_id_event_id_fkey"
            columns: ["owner_id", "event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["owner_id", "id"]
          },
        ]
      }
      studio_profiles: {
        Row: {
          brand_settings: NonNullable<Json>
          contact_email: string | null
          contact_phone: string | null
          created_at: string
          logo_url: string | null
          owner_id: string
          studio_name: string
          timezone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          brand_settings?: NonNullable<Json>
          contact_email?: string | null
          contact_phone?: string | null
          created_at?: string
          logo_url?: string | null
          owner_id: string
          studio_name?: string
          timezone?: string
          updated_at?: string
        }
        Update: {
          brand_settings?: NonNullable<Json>
          contact_email?: string | null
          contact_phone?: string | null
          created_at?: string
          logo_url?: string | null
          owner_id?: string
          studio_name?: string
          timezone?: string
          updated_at?: string
        }
        Relationships: []
      }
      team_members: {
        Row: {
          display_name: string | null
          email: string
          id: string
          invited_at: string
          joined_at: string | null
          owner_id: string
          role: string
          status: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          display_name?: string | null
          email: string
          id?: string
          invited_at?: string
          joined_at?: string | null
          owner_id: string
          role?: string
          status?: string
          user_id?: string | null
        }
        Update: {
          display_name?: string | null
          email?: string
          id?: string
          invited_at?: string
          joined_at?: string | null
          owner_id?: string
          role?: string
          status?: string
          user_id?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      lens_clear_event_face_index: {
        Args: { p_actor_id: string; p_event_id: string }
        Returns: number
      }
      lens_create_gallery_access_token: {
        Args: {
          p_access_type: string
          p_actor_id: string
          p_event_id: string
          p_expires_at?: string
          p_label?: string
          p_token_hash: string
        }
        Returns: string
      }
      lens_get_studio_gallery_actions: {
        Args: { p_actor_id: string }
        Returns: Json
      }
      lens_record_client_gallery_activity: {
        Args: {
          p_action: string
          p_media_asset_id?: string
          p_token_hash: string
        }
        Returns: Json
      }
      lens_record_guest_download: {
        Args: {
          p_media_asset_id: string
          p_notice_version: string
          p_session_hash: string
          p_token_hash: string
        }
        Returns: Json
      }
      lens_register_guest_access: {
        Args: {
          p_device_label: string
          p_email: string
          p_event_token_hash: string
          p_guest_name: string
          p_individual_token_hash: string
          p_mobile: string
        }
        Returns: Json
      }
      lens_resolve_gallery_access_token: {
        Args: { p_token_hash: string }
        Returns: Json
      }
      lens_revoke_gallery_access_tokens: {
        Args: { p_access_type: string; p_actor_id: string; p_event_id: string }
        Returns: number
      }
      lens_search_guest_faces: {
        Args: {
          p_descriptor: Json
          p_limit?: number
          p_notice_version: string
          p_session_hash: string
          p_threshold?: number
          p_token_hash: string
        }
        Returns: Json
      }
      lens_set_event_face_index_consent: {
        Args: {
          p_accepted: boolean
          p_actor_id: string
          p_event_id: string
          p_notice_version: string
        }
        Returns: Json
      }
      lens_set_guest_search_consent: {
        Args: {
          p_accepted: boolean
          p_notice_version: string
          p_session_hash: string
          p_token_hash: string
        }
        Returns: Json
      }
      lens_update_client_favorite: {
        Args: {
          p_favorited: boolean
          p_media_asset_id: string
          p_token_hash: string
        }
        Returns: Json
      }
      lens_update_client_selection: {
        Args: {
          p_media_asset_id: string
          p_note?: string
          p_selected: boolean
          p_token_hash: string
        }
        Returns: Json
      }
      lens_update_guest_favorite: {
        Args: {
          p_favorited: boolean
          p_media_asset_id: string
          p_notice_version: string
          p_session_hash: string
          p_token_hash: string
        }
        Returns: Json
      }
      lens_upsert_event_face_embeddings: {
        Args: {
          p_actor_id: string
          p_embeddings: Json
          p_event_id: string
          p_media_asset_id: string
          p_model_name: string
          p_model_version: string
        }
        Returns: number
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  private: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const
