import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { Business, Category } from "../types";

export function cn(...inputs: ClassValue[]) { return twMerge(clsx(inputs)); }

export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLng = (b.lng - a.lng) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

export function formatDistance(km: number) { return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(km < 10 ? 1 : 0)} km`; }
export function categoryLabel(value: Category) {
  return ({ bank: "Bank", hotel_restaurant: "Hotel & restaurant", hospital_clinic: "Hospital & clinic", salon: "Salon", government_office: "Government office", service_centre: "Service centre", other: "Business" })[value];
}
export function mapsSearchUrl(business: Business) { return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${business.name}, ${business.address}, ${business.locality}`)}`; }
export function money(value: number | null) { return value === null ? "No fee" : new Intl.NumberFormat(undefined, { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value); }
export function friendlyError(error: unknown) {
  const message = error instanceof Error ? error.message : String((error as { message?: string } | null)?.message || error || "Something went wrong.");
  if (/invalid login credentials/i.test(message)) return "Email or password is incorrect.";
  if (/email not confirmed/i.test(message)) return "Please confirm your email using the link we sent, then sign in.";
  if (/redirect.*(not allowed|invalid)|not allowed.*redirect/i.test(message)) return "This site URL is not allowed by Supabase Auth. Add it under Authentication → URL Configuration.";
  return message;
}
