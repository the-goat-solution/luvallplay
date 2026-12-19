// The clubs on a plain street map (MapLibre with OpenFreeMap's pictures; no satellite view, no account, no key). Loaded
// only when the map is opened: the file's name keeps it out of the offline copy (vite.config.ts). The map frames the
// clubs. Once the person has let the app know where they are (where.ts), a dot shows them and the map frames them with
// the nearest clubs; the position itself is never sent (only the map pictures around it are fetched).
import { useEffect, useRef, useState } from "react";
import { LngLatBounds, Map as MapView, Marker, NavigationControl, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import { useMode } from "../../hooks.tsx";
import { wearClubLook, type LookSource } from "../../components/club-look.ts";
import { initials } from "../../lib/home.ts";
import { distanceKm, type FoundClub, type Position } from "../../lib/club-search.ts";
import { useClubPageT } from "./words.ts";

setWorkerUrl(workerUrl);

/** How much of the map's foot the picked club's card covers, in px, a pin's half included. */
const COVERED = 170;

const style = (mode: "light" | "dark") => `https://tiles.openfreemap.org/styles/${mode === "dark" ? "dark" : "positron"}`;

/** Where the person had moved the map to, kept for coming back from a club (the same clubs on it). */
let left: { clubs: string; center: [number, number]; zoom: number } | null = null;
/** The position the map was last framed around, so coming back from a club doesn't throw the view away. */
let framedMe = "";

/** How many of the nearest clubs are framed with the person. */
const NEAREST = 2;

/** A club's pin: its logo, else its initials. A button, so it is reached and pressed like any other. */
function pin(club: FoundClub, press: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "club-pin";
  button.setAttribute("aria-label", club.name);
  if (club.logoUrl) {
    const img = document.createElement("img");
    img.src = club.logoUrl;
    img.alt = "";
    button.append(img);
  } else {
    button.textContent = initials(club.name);
  }
  // Not a tap on the map behind it (which puts the card away).
  button.addEventListener("click", (e) => { e.stopPropagation(); press(); });
  return button;
}

export default function ClubMap({ clubs, lookOf, selected, onSelect, me }: { clubs: readonly FoundClub[]; lookOf: (slug: string) => LookSource; selected: string | null; onSelect: (slug: string | null) => void; me?: Position | null }) {
  const w = useClubPageT();
  const mode = useMode();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapView | null>(null);
  const pins = useRef(new globalThis.Map<string, HTMLElement>());
  const select = useRef(onSelect);
  select.current = onSelect;
  const [failed, setFailed] = useState(false);
  const placed = clubs.filter((c) => c.position);
  // Which clubs are on it: the pins are redrawn only when that changes, not on every keystroke.
  const shown = placed.map((c) => c.slug).join(",");
  const current = useRef(shown);
  current.current = shown;

  useEffect(() => {
    if (!box.current) return;
    let view: MapView;
    try {
      view = new MapView({
        container: box.current,
        style: style(mode),
        center: [0, 0],
        zoom: 1,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        attributionControl: { compact: true },
      });
    } catch {
      // No WebGL on this device.
      setFailed(true);
      return;
    }
    view.touchZoomRotate.disableRotation();
    view.keyboard.disableRotation();
    view.addControl(new NavigationControl({ showCompass: false }), "top-right");
    // Only a map that never got its style is a failure: one missing tile is not.
    let styled = false;
    view.once("styledata", () => (styled = true));
    view.on("error", () => {
      if (!styled) setFailed(true);
    });
    // A tap on the map itself, away from a pin, puts the picked club's card away.
    view.on("click", () => select.current(null));
    map.current = view;
    return () => {
      const { lng, lat } = view.getCenter();
      left = { clubs: current.current, center: [lng, lat], zoom: view.getZoom() };
      map.current = null;
      view.remove();
    };
    // The look changes below, in place: a new map would lose where the person had moved to.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const drawn = useRef(mode);
  useEffect(() => {
    if (drawn.current === mode) return;
    drawn.current = mode;
    map.current?.setStyle(style(mode));
  }, [mode]);

  useEffect(() => {
    const view = map.current;
    if (!view) return;
    const markers = placed.map((c) => {
      const element = pin(c, () => select.current(c.slug));
      pins.current.set(c.slug, element);
      return new Marker({ element }).setLngLat([c.position!.longitude, c.position!.latitude]).addTo(view);
    });
    if (left?.clubs === shown) {
      view.jumpTo({ center: left.center, zoom: left.zoom });
    } else if (placed.length) {
      const bounds = new LngLatBounds();
      for (const c of placed) bounds.extend([c.position!.longitude, c.position!.latitude]);
      // Clear of the zoom buttons at the side and the map's credit line at the foot.
      view.fitBounds(bounds, { padding: { top: 40, left: 40, right: 72, bottom: 96 }, maxZoom: 13, animate: false });
    }
    return () => {
      for (const m of markers) m.remove();
      pins.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  // Where the person is: a dot, and the map framed around them and the nearest clubs (once per new position).
  const meKey = me ? `${me.latitude.toFixed(4)},${me.longitude.toFixed(4)}` : "";
  useEffect(() => {
    const view = map.current;
    if (!view || !me) return;
    const dot = document.createElement("div");
    dot.className = "club-me";
    dot.setAttribute("role", "img");
    dot.setAttribute("aria-label", w("find_map_you"));
    const marker = new Marker({ element: dot }).setLngLat([me.longitude, me.latitude]).addTo(view);
    if (framedMe !== meKey) {
      framedMe = meKey;
      const bounds = new LngLatBounds([me.longitude, me.latitude], [me.longitude, me.latitude]);
      const near = placed
        .map((c) => ({ c, km: distanceKm(me, c.position!) }))
        .sort((a, b) => a.km - b.km)
        .slice(0, NEAREST);
      for (const { c } of near) bounds.extend([c.position!.longitude, c.position!.latitude]);
      view.fitBounds(bounds, { padding: { top: 40, left: 40, right: 72, bottom: 96 }, maxZoom: 14, animate: false });
    }
    return () => {
      marker.remove();
    };
    // The position and the map's own pins: not on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meKey, shown]);

  useEffect(() => {
    for (const [slug, element] of pins.current) element.setAttribute("aria-pressed", String(slug === selected));
  }, [selected, shown]);

  // Each pin in its club's look, and with its logo, once that is read (after the pins, and again as more arrive).
  useEffect(() => {
    for (const [slug, element] of pins.current) {
      const theme = lookOf(slug)?.theme;
      wearClubLook(element, theme, mode);
      const logo = theme?.logoUrl;
      if (logo && !element.querySelector("img")) {
        const img = document.createElement("img");
        img.src = logo;
        img.alt = "";
        element.replaceChildren(img);
      }
    }
  });

  // A pin tapped near the foot would be under its club's card (FindClubs.tsx): move the map up to clear it.
  useEffect(() => {
    const view = map.current;
    const at = placed.find((c) => c.slug === selected)?.position;
    if (!view || !at) return;
    const under = view.project([at.longitude, at.latitude]).y - (view.getContainer().clientHeight - COVERED);
    if (under > 0) view.panBy([0, under]);
    // Only when another pin is picked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  if (failed) return <p className="notice" role="alert">{w("find_map_error")}</p>;
  return <div ref={box} className="club-map" role="region" aria-label={w("find_map_label")} />;
}

/**
 * One club's place on a small map (the club page's "Where", About.tsx): a pin at the address, at street level. Still,
 * so the page scrolls over it; the maps app is for moving around. Here, not in a file of its own, so the map library
 * stays in this one chunk, out of the offline copy.
 */
export function PlaceMap({ latitude, longitude, label }: { latitude: number; longitude: number; label: string }) {
  const w = useClubPageT();
  const mode = useMode();
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!box.current) return;
    let view: MapView;
    try {
      view = new MapView({ container: box.current, style: style(mode), center: [longitude, latitude], zoom: 15, interactive: false, attributionControl: { compact: true } });
    } catch {
      setFailed(true);
      return;
    }
    let styled = false;
    view.once("styledata", () => (styled = true));
    view.on("error", () => {
      if (!styled) setFailed(true);
    });
    const color = getComputedStyle(box.current).getPropertyValue("--primary").trim() || undefined;
    new Marker({ color }).setLngLat([longitude, latitude]).addTo(view);
    return () => view.remove();
  }, [latitude, longitude, mode]);
  if (failed) return <p className="notice" role="alert">{w("find_map_error")}</p>;
  return <div ref={box} className="place-map" role="img" aria-label={label} />;
}
