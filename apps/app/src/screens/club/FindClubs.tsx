// Find a club (the new navigation): the top bar's search opens it, its field focused. The in-app club directory is
// being built (the API's GET /api/v1/app/clubs/directory?q=&limit=&cursor=, answering { clubs: [{ slug, name,
// logoUrl, sports, city, memberCount }], nextCursor }); until it is wired in here, the page says so plainly and offers
// the website's club finder (not in the store app, where that page isn't open yet) or the club's invite link.
import { useId, useState } from "react";
import { useLang, useT } from "../../hooks.tsx";
import { Icon } from "../../components/Icon.tsx";
import { isNative } from "../../lib/native/platform.ts";
import { useClubPageT } from "./words.ts";
import "../../styles/club.css";

export default function FindClubsScreen() {
  const t = useT();
  const w = useClubPageT();
  const lang = useLang();
  const id = useId();
  const [q, setQ] = useState("");
  const asked = q.trim().length > 0;
  return (
    <section className="screen stack" data-screen="clubs_find" data-state={asked ? "empty" : "ready"}>
      <h1 className="page-title">{t("clubs_find")}</h1>
      <p className="muted small">{w("clubs_find_sub")}</p>
      <form role="search" className="find-field" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor={id}>{w("clubs_find_field")}</label>
        {/* Opened from the top bar's search to type at once. */}
        {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
        <input id={id} type="search" enterKeyHint="search" autoComplete="off" autoFocus value={q} onChange={(e) => setQ(e.target.value)} />
      </form>
      <div className="card stack empty-state" role="status">
        <span className="empty-icon"><Icon name="search" size={28} /></span>
        <h2 className="title">{w(asked ? "clubs_find_none_title" : "clubs_find_start_title")}</h2>
        <p className="muted">{w(asked ? "clubs_find_none_body" : "clubs_find_start_body")}</p>
        {asked && !isNative() && (
          <div>
            <a className="button" href={`https://luvallplay.com/${lang}/find-a-club`} target="_blank" rel="noopener noreferrer">
              {w("clubs_find_web")}
              <Icon name="external" size={18} />
            </a>
          </div>
        )}
      </div>
    </section>
  );
}
