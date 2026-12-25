import { APIProvider, Map, Marker } from "@vis.gl/react-google-maps";
import type { Business } from "../types";

export function BusinessMap({ apiKey, businesses, center, onSelect }: { apiKey: string; businesses: Business[]; center: { lat: number; lng: number }; onSelect: (business: Business) => void }) {
  return <APIProvider apiKey={apiKey}><div className="google-map-wrap"><Map defaultCenter={center} defaultZoom={13} gestureHandling="greedy" mapTypeControl={false} streetViewControl={false} style={{ width: "100%", height: "100%" }}>
    {businesses.map(business => <Marker key={business.id} position={{ lat: business.latitude, lng: business.longitude }} title={`${business.name} · ${business.queue?.waiting_count || 0} waiting`} onClick={() => onSelect(business)} />)}
  </Map></div></APIProvider>;
}
