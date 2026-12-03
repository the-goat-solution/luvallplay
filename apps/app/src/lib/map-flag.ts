// Whether this build has the club map. VITE_MAP_OFF=1 leaves it out, and the map library with it: for a region that
// may not use the map provider (packages/core/src/regional-services.ts, "openfreemap").
export const MAP_ON = import.meta.env.VITE_MAP_OFF !== "1";
