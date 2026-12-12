export interface ResolvedLocation {
  latitude: number;
  longitude: number;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
}

export const getMapboxToken = () => process.env.EXPO_PUBLIC_MAPBOX_TOKEN || '';

export const reverseGeocodeCoords = async (
  lat: number,
  lng: number
): Promise<ResolvedLocation> => {
  let address: string | null = null;
  let city: string | null = null;
  let state: string | null = null;
  let country: string | null = null;

  try {
    const token = getMapboxToken();
    if (token) {
      const res = await fetch(
        `https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json?access_token=${encodeURIComponent(
          token
        )}&limit=1`
      );
      if (res.ok) {
        const data = await res.json();
        const f = data?.features?.[0];
        if (f) {
          address = f.place_name || null;
          const ctx = Array.isArray(f.context) ? f.context : [];
          const findCtx = (prefix: string) =>
            ctx.find((c: any) => String(c.id || '').startsWith(prefix))?.text || null;
          city = findCtx('place') || findCtx('locality') || findCtx('district') || null;
          state = findCtx('region');
          country = findCtx('country');
        }
      }
    }

    if (!city && !address) {
      const osmRes = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`
      );
      if (osmRes.ok) {
        const osm = await osmRes.json();
        address = osm?.display_name || null;
        city =
          osm?.address?.city ||
          osm?.address?.town ||
          osm?.address?.village ||
          osm?.address?.suburb ||
          null;
        state = osm?.address?.state || null;
        country = osm?.address?.country || null;
      }
    }
  } catch {}

  return {
    latitude: lat,
    longitude: lng,
    address: address || (city ? [city, state, country].filter(Boolean).join(', ') : 'Detected GPS Location'),
    city,
    state,
    country,
  };
};
