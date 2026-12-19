export interface ViewerConfig {
  db_path: string
  pic_path: string
  fallback_pic_path: string
  ptt_path: string
  video_path: string
  file_path: string
  avatar_path: string
  qqnt_export_path: string
  data_dir: string
  dataline_owner: string
}

export interface SourceInspection {
  ready_to_import: boolean
  db_dir: {
    raw: string
    resolved: string
    exists: boolean
    files: Record<string, { exists: boolean; size_bytes: number }>
  }
  pic_dir: {
    raw: string
    resolved: string
    exists: boolean
    counts: Record<string, number>
    total_files: number
  }
  ptt_dir: { raw: string; resolved: string; exists: boolean; total_files: number }
  video_dir: { raw: string; resolved: string; exists: boolean; total_files: number }
  file_dir: { raw: string; resolved: string; exists: boolean; total_files: number }
  avatar_dir: { raw: string; resolved: string; exists: boolean; total_files: number }
  qqnt_export_dir: { raw: string; resolved: string; exists: boolean }
}

export interface ImportStats {
  conversations: number
  c2c_messages: number
  group_messages: number
  dataline_messages: number
  total_messages: number
  media_total: number
  media_found: number
  media_missing: number
  parse_errors: number
}

export interface ImportJobStatus {
  state: 'idle' | 'running' | 'completed' | 'failed' | 'cancelled'
  stage: string
  stage_label: string
  stage_index: number
  total_stages: number
  progress: number
  current: number
  total: number
  speed: number
  message: string
  error: string | null
  elapsed_sec: number
  eta_sec: number | null
  stats: ImportStats
  logs: { time: string; level: string; text: string }[]
  stages: { key: string; label: string }[]
}

export interface FieldValidation {
  status: 'ok' | 'warn' | 'error'
  message: string
  resolved: string
}

export interface ConfigValidation {
  can_save: boolean
  fields: Record<string, FieldValidation>
  sources: SourceInspection
}

export interface ImportOverview {
  config: ViewerConfig
  defaults: ViewerConfig
  sources: SourceInspection
  validation: ConfigValidation
  index: {
    indexed: boolean
    imported_at: string | null
    stats: ImportStats | null
    db_size_bytes?: number
  }
  job: ImportJobStatus
}

export interface Conversation {
  id: string
  conv_type: 'c2c' | 'group' | 'dataline'
  peer_qq: string | null
  peer_uid: string | null
  title: string
  nickname: string | null
  remark: string | null
  avatar_url: string | null
  message_count: number
  first_ts: number | null
  last_ts: number | null
  last_preview: string | null
  last_sender: string | null
  image_count: number
  voice_count: number
  video_count: number
  file_count: number
}

export interface Member {
  conv_id: string
  member_id: string
  qq_num: string | null
  display_name: string
  nickname: string | null
  remark: string | null
  group_nickname: string | null
  avatar_url: string | null
  is_self: number
  is_owner: number
  is_admin: number
}

export interface MessageElement {
  type: string
  content: Record<string, any>
}

export interface Reaction {
  emoji_id: string
  count: number
  is_self: boolean
}

export interface ChatMessage {
  seq_idx: number
  conv_id: string
  msg_id: string | null
  msg_seq: number | null
  timestamp: number
  date_str: string
  sender_id: string
  sender_qq: string | null
  sender_name: string | null
  is_self: boolean
  primary_type: string
  preview_text: string
  elements: MessageElement[]
  reactions: Reaction[]
  quoted_msg_id: string | null
  quoted_msg_seq: number | null
}

export interface SearchHit {
  seq_idx: number
  conv_id: string
  conv_title: string | null
  timestamp: number
  date_str: string
  sender_name: string | null
  is_self: number
  primary_type: string
  search_text: string
  preview_text: string
}

export interface DailyStat {
  date_str: string
  msg_count: number
  first_seq_idx: number
}

export interface MediaItem {
  id: number
  conv_id: string
  msg_seq_idx: number
  timestamp: number
  date_str: string
  month_str: string
  media_type: 'image' | 'video' | 'file' | 'voice'
  md5: string | null
  filename: string | null
  width: number
  height: number
  size_bytes: number
  duration: number
  is_sticker: number
  is_flash: number
  available: number
  tier: string | null
}
