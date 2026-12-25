export type UserRole = "customer" | "owner";
export type Category = "bank" | "hotel_restaurant" | "hospital_clinic" | "salon" | "government_office" | "service_centre" | "other";
export type TokenStatus = "waiting" | "called" | "served" | "skipped" | "cancelled";

export interface Profile { id: string; full_name: string; role: UserRole; phone: string | null; created_at: string }
export interface Business {
  id: string; owner_id: string; name: string; category: Category; description: string; address: string; locality: string;
  latitude: number; longitude: number; phone: string | null; published: boolean; created_at: string;
  queue?: QueueState;
  today_hours?: { opens_at: string | null; closes_at: string | null; is_closed: boolean } | null;
}
export interface QueueState { is_open: boolean; is_paused: boolean; capacity: number; average_service_minutes: number; waiting_count: number; current_token: number | null; estimated_wait_minutes: number }
export interface BusinessService { id: string; business_id: string; name: string; description: string; price: number | null; estimated_minutes: number; is_active: boolean }
export interface BusinessHour { id: string; business_id: string; weekday: number; opens_at: string | null; closes_at: string | null; is_closed: boolean }
export interface BusinessImage { id: string; business_id: string; image_url: string; alt_text: string; sort_order: number }
export interface QueueToken {
  id: string; business_id: string; user_id: string; service_id: string | null; token_number: number; status: TokenStatus;
  display_name: string; estimated_minutes: number; created_at: string; called_at: string | null; completed_at: string | null;
  businesses?: Pick<Business, "id" | "name" | "category" | "address" | "locality">;
  business_services?: Pick<BusinessService, "name"> | null;
}
export interface TokenPosition { position: number; parties_ahead: number; estimated_wait_minutes: number; current_token: number | null }
export interface AppNotification { id: string; token_id: string | null; title: string; message: string; kind: string; created_at: string; read_at: string | null }
export interface DirectoryBusiness extends Business { queue: QueueState }
export interface WeeklyAnalytics { day: string; bookings: number; served: number; average_wait_minutes: number }
export interface OwnerAnalytics { customers_served: number; waiting_customers: number; average_wait_minutes: number; daily_bookings: number; weekly: WeeklyAnalytics[] }

export const CATEGORIES: { id: Category; label: string; icon: string }[] = [
  { id: "bank", label: "Banks", icon: "Landmark" },
  { id: "hotel_restaurant", label: "Hotels & restaurants", icon: "Utensils" },
  { id: "hospital_clinic", label: "Hospitals & clinics", icon: "HeartPulse" },
  { id: "salon", label: "Salons", icon: "Scissors" },
  { id: "government_office", label: "Government offices", icon: "Building2" },
  { id: "service_centre", label: "Service centres", icon: "Wrench" },
  { id: "other", label: "Other businesses", icon: "Store" },
];

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
