// One listing (/market/<id>): its photos, price, title and condition; who
// sells it (a club's "Club" badge, or the seller's Marketplace name and the
// trade-at-your-own-risk notice); then one primary action that changes with
// the state ("I want to buy" → "Waiting for the seller" → "Contact seller");
// the description; and the public questions and answers. Report and block
// are in the "···" menu. Anything the person can't see (another club's,
// hidden, a blocked seller's, a missing or malformed id) reads exactly the
// same: "This listing isn't available."
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link, useParams, useRouter } from "@tanstack/react-router";
import { contactMailto } from "@luvallplay/core/marketplace";
import { Dialog } from "../../components/Dialog.tsx";
import { Icon } from "../../components/Icon.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { OverflowMenu, type MenuItem } from "../../components/OverflowMenu.tsx";
import { codeOf, useListing, useMarketActions, useQuestions } from "./data.ts";
import { useMarketDialogs } from "./Dialogs.tsx";
import { PageSkeleton } from "../../components/Skeleton.tsx";
import { MarketGate, Missing } from "./Gate.tsx";
import { safePhoto } from "./ListingCard.tsx";
import { buyerAction, errorKey, priceText, sportName, statusClass, textLength, type Listing, type MarketMe, type Question } from "./logic.ts";
import { useMarketT, type MarketT } from "./words.ts";
import type { MarketKey } from "@luvallplay/i18n/market";
import { goesBack } from "../../lib/back.ts";
import { navV2 } from "../../lib/nav-v2-load.ts";

export default function ListingDetailScreen() {
  const { id = "" } = useParams({ strict: false }) as { id?: string };
  return (
    <MarketGate need="access" skeleton={<PageSkeleton />}>
      {(me) => <OneListing key={id} id={id} me={me} />}
    </MarketGate>
  );
}

function OneListing({ id, me }: { id: string; me: MarketMe }) {
  const { t, lang } = useMarketT();
  const listingId = /^[1-9][0-9]{0,15}$/.test(id) ? Number(id) : null;
  const valid = listingId !== null && Number.isSafeInteger(listingId);
  const listing = useListing(listingId ?? 0, valid);
  const [blocked, setBlocked] = useState<string | null>(null);
  const { dialogs, element } = useMarketDialogs({ onBlocked: (who, seller) => seller && setBlocked(who.displayName) });

  if (blocked) return <BlockedNotice name={blocked} />;
  if (!valid || (listing.error as { status?: number } | null)?.status === 404) return <Missing text={t("listing_missing")} />;
  if (!listing.data) {
    return listing.isError ? (
      <section className="screen stack" data-screen="nav_market" data-state="error">
        <LoadError onRetry={() => void listing.refetch()} />
      </section>
    ) : (
      <PageSkeleton />
    );
  }
  const l = listing.data;
  const joined = me.member !== null && me.rulesCurrent;
  const menu: MenuItem[] = l.mine
    ? []
    : [
        { label: t("menu_report_listing"), onSelect: () => dialogs.report({ type: "listing", id: l.id, title: t("report_listing"), author: l.seller }) },
        ...(l.seller ? [{ label: t("menu_block", { name: l.seller.displayName }), onSelect: () => dialogs.block(l.seller as NonNullable<Listing["seller"]>, true), danger: true }] : []),
      ];

  return (
    <section className="screen stack market market-detail" data-screen="nav_market" data-state="ready" data-listing={l.id}>
      {/* The new navigation's top bar has Back. */}
      {!navV2 && (
        <Link to="/market" search={{}} className="back">
          <Icon name="chevronLeft" size={20} />
          {t("back_to_market")}
        </Link>
      )}
      {element}
      <div className="market-detail-grid">
        <Photos listing={l} t={t} />
        <div className="stack market-detail-side">
          <div className="market-detail-head">
            <div className="stack-tight">
              <p className="market-detail-price">{priceText(l.priceMinor, l.currency, t)}</p>
              <h1 className="market-detail-title">{l.title}</h1>
              <p className="muted small">
                {t("facts", { condition: t(`condition_${l.condition}` as MarketKey), category: t(`category_${l.category}` as MarketKey), sport: sportName(l.sport, lang) })}
                {l.city ? ` · ${l.city}` : ""}
              </p>
            </div>
            <OverflowMenu label={t("menu_label")} items={menu} />
          </div>
          <Seller listing={l} t={t} />
          {l.mine ? <OwnPanel listing={l} t={t} /> : <BuyerPanel listing={l} joined={joined} t={t} />}
          {l.description && (
            <div className="market-description">
              {l.description.split(/\n{2,}/).map((para, i) => <p key={i}>{para}</p>)}
            </div>
          )}
        </div>
      </div>
      {/* A club's listing has no one to answer in public yet (Admin answers no questions: Task 6's follow-up; the server
          refuses them, 400 club_listing), so no box to ask in: questions go to the club's inbox. */}
      {l.club ? (
        <section className="card stack market-questions" data-testid="club-questions">
          <p className="muted">{t("club_questions")}</p>
          <div>
            <Link to="/inbox/new" className="button">{t("club_questions_open")}</Link>
          </div>
        </section>
      ) : (
        <Questions listing={l} me={me} joined={joined} t={t} dialogs={dialogs} />
      )}
    </section>
  );
}

/** The photos, one after another, sideways (one fills the width; swipe or scroll for the next). */
function Photos({ listing, t }: { listing: Listing; t: MarketT }) {
  const photos = listing.photos.filter((p) => safePhoto(p.url));
  if (photos.length === 0) {
    return (
      <div className="market-photos market-photos-none" aria-hidden="true">
        <Icon name="image" size={40} />
      </div>
    );
  }
  return (
    <ul className="market-photos" tabIndex={0} aria-label={t("photos_label")}>
      {photos.map((p, i) => (
        <li key={p.position} className={p.state === "approved" ? undefined : "market-photo-waiting"}>
          <img src={safePhoto(p.url) as string} alt={t("photo_of", { n: i + 1, total: photos.length })} loading={i === 0 ? "eager" : "lazy"} decoding="async" />
        </li>
      ))}
    </ul>
  );
}

/** Who sells it: the club (with the badge, and that the club takes payment itself), or the player and the notice. */
function Seller({ listing, t }: { listing: Listing; t: MarketT }) {
  if (listing.club) {
    return (
      <div className="stack-tight">
        <p className="market-seller">
          <span className="market-club-badge market-club-badge-inline">{t("club_badge")}</span>
          <span>{t("sold_by_club", { club: listing.club.name })}</span>
        </p>
        <p className="muted small">{t("club_note")}</p>
      </div>
    );
  }
  return (
    <div className="stack-tight">
      {listing.seller && <p className="market-seller">{t("sold_by", { name: listing.seller.displayName })}</p>}
      {listing.unverified && (
        <p className="notice market-unverified" data-testid="market-unverified">
          <Icon name="shield" size={18} />
          <span>{t("unverified")}</span>
        </p>
      )}
    </div>
  );
}

/** The other person's email, as a mailto: link built here (each part encoded: the API never sends a link). */
function ContactCard({ listingId, label, t }: { listingId: number; label: string; t: MarketT }) {
  const { contact } = useMarketActions();
  const link = useRef<HTMLAnchorElement>(null);
  const got = contact.data;
  useEffect(() => {
    if (got) link.current?.focus();
  }, [got]);
  if (got) {
    return (
      <div className="stack-tight market-contact" data-testid="market-contact">
        <a ref={link} className="button button-primary" href={contactMailto(got.email, got.subject)}>
          <Icon name="inbox" size={20} />
          {t("contact_write", { name: got.name })}
        </a>
        <p className="small"><strong>{got.email}</strong></p>
        <p className="muted small">{t("contact_body")}</p>
      </div>
    );
  }
  return (
    <div className="stack-tight">
      <div>
        <button type="button" className="button button-primary" disabled={contact.isPending} onClick={() => contact.mutate(listingId)}>
          {label}
        </button>
      </div>
      {contact.isError && <p className="notice notice-error" role="alert">{t(errorKey(codeOf(contact.error)))}</p>}
    </div>
  );
}

/** The buyer's one action, by state; the commit screen says the email sentence above its button. */
function BuyerPanel({ listing, joined, t }: { listing: Listing; joined: boolean; t: MarketT }) {
  const actions = useMarketActions();
  const [asking, setAsking] = useState(false);
  const [takingBack, setTakingBack] = useState<number | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const action = buyerAction(listing);
  const committed = (ok: boolean, text: string) => setSaid((ok ? "ok:" : "no:") + text);

  let body;
  switch (action.kind) {
    case "want":
      body = joined ? (
        <div>
          <button type="button" className="button button-primary" onClick={() => setAsking(true)}>{t("act_want")}</button>
        </div>
      ) : (
        <div className="stack-tight">
          <p className="muted small">{t("join_needed")}</p>
          <div>
            <Link to="/market/$id" params={{ id: "join" }} search={{ next: `/market/${listing.id}` } as never} className="button button-primary">{t("preview_join")}</Link>
          </div>
        </div>
      );
      break;
    case "waiting":
      body = (
        <div className="stack-tight">
          <p className="market-state" role="status">
            <Icon name="inbox" size={18} />
            <strong>{t("act_waiting")}</strong>
          </p>
          <p className="muted small">{t(listing.club ? "act_waiting_body_club" : "act_waiting_body")}</p>
          <div>
            <button
              type="button"
              className="button button-quiet button-small"
              disabled={actions.withdraw.isPending}
              onClick={() => actions.withdraw.mutate({ commitmentId: action.commitmentId, listingId: listing.id }, { onSuccess: () => committed(true, t("act_withdrawn_done")), onError: (e) => committed(false, t(errorKey(codeOf(e)))) })}
            >
              {t("act_withdraw")}
            </button>
          </div>
        </div>
      );
      break;
    case "contact":
      body = (
        <div className="stack-tight">
          <ContactCard listingId={listing.id} label={listing.club ? t("act_contact_club") : t("act_contact_seller")} t={t} />
          <div>
            <button type="button" className="button button-quiet button-small" disabled={actions.withdraw.isPending} onClick={() => setTakingBack(action.commitmentId)}>
              {t("act_withdraw_confirmed")}
            </button>
          </div>
        </div>
      );
      break;
    case "reserved":
      body = <p className="market-state"><strong>{t("act_reserved")}</strong></p>;
      break;
    case "ended":
      body = <p className="muted">{t(action.state === "declined" ? "state_declined" : action.state === "released" ? "state_released" : "state_withdrawn")}</p>;
      break;
    default:
      body = null;
  }

  return (
    <div className="stack-tight market-action" data-action={action.kind}>
      {body}
      {said && <p className={said.startsWith("ok:") ? "notice" : "notice notice-error"} role={said.startsWith("ok:") ? "status" : "alert"}>{said.slice(3)}</p>}
      {takingBack !== null && (
        <Dialog label={t("act_withdraw_confirmed_q")} onClose={() => setTakingBack(null)}>
          <p>{t("act_withdraw_confirmed_q")}</p>
          <div className="actions">
            <button
              type="button"
              className="button button-danger"
              disabled={actions.withdraw.isPending}
              onClick={() =>
                actions.withdraw.mutate(
                  { commitmentId: takingBack, listingId: listing.id },
                  { onSuccess: () => { setTakingBack(null); committed(true, t("act_withdrawn_done")); }, onError: (e) => { setTakingBack(null); committed(false, t(errorKey(codeOf(e)))); } },
                )
              }
            >
              {t("act_withdraw")}
            </button>
            <button type="button" className="button" onClick={() => setTakingBack(null)}>{t("cancel")}</button>
          </div>
        </Dialog>
      )}
      {asking && (
        <CommitDialog
          listing={listing}
          t={t}
          onClose={() => setAsking(false)}
          onDone={() => {
            setAsking(false);
            committed(true, t("commit_done"));
          }}
        />
      )}
    </div>
  );
}

function CommitDialog({ listing, t, onClose, onDone }: { listing: Listing; t: MarketT; onClose: () => void; onDone: () => void }) {
  const { commit } = useMarketActions();
  const [problem, setProblem] = useState<string | null>(null);
  const title = t("commit_title", { title: listing.title });
  const send = () =>
    commit.mutate(
      { listingId: listing.id, termsVersion: listing.termsVersion },
      { onSuccess: onDone, onError: (e) => setProblem(t(errorKey(codeOf(e)))) },
    );
  return (
    <Dialog label={title} onClose={onClose} className="market-commit">
      <h2>{title}</h2>
      <p className="market-detail-price">{priceText(listing.priceMinor, listing.currency, t)}</p>
      <p data-testid="commit-email"><strong>{t(listing.club ? "commit_email_club" : "commit_email")}</strong></p>
      <p className="muted">{t("commit_pay")}</p>
      {problem && <p className="notice notice-error" role="alert">{problem}</p>}
      <div className="actions">
        <button type="button" className="button button-primary" disabled={commit.isPending} onClick={send}>
          {commit.isPending ? t("sending") : t("commit_send")}
        </button>
        <button type="button" className="button" onClick={onClose}>{t("cancel")}</button>
      </div>
    </Dialog>
  );
}

/** The seller's own view: where the listing stands, the photo check, and the buyer's address once they accepted one. */
function OwnPanel({ listing, t }: { listing: Listing; t: MarketT }) {
  const own = listing.own;
  if (!own) return null;
  return (
    <div className="card stack market-own" data-testid="market-own">
      <div className="card-head">
        <h2>{t("own_title")}</h2>
        <span className={statusClass(own.status)}>{t(`status_${own.status}` as MarketKey)}</span>
      </div>
      {own.hidden && <p className="notice notice-error">{t("hidden")}</p>}
      {own.photoCheck === "waiting" && <p className="notice">{t("photo_waiting")}</p>}
      {own.photoCheck === "refused" && <p className="notice notice-error">{t("photo_refused")}</p>}
      {(own.status === "committed" || own.status === "sold") && !own.hidden && <ContactCard listingId={listing.id} label={t("act_contact_buyer")} t={t} />}
      {/* Committed: no edit (the server answers 409 committed); said here, with the way on. */}
      {own.status === "committed" && <p className="muted small" data-testid="edit-locked">{t("edit_committed")}</p>}
      <div className="actions">
        {(own.status === "active" || own.status === "expired") && !own.hidden && (
          <Link to="/market/$id" params={{ id: String(listing.id) }} search={{ edit: 1 } as never} className="button button-small" data-testid="market-edit">
            {t("act_edit")}
          </Link>
        )}
        <Link to="/market/$id" params={{ id: "mine" }} className="button button-small">{t("my_listings")}</Link>
      </div>
    </div>
  );
}

/** The public questions and answers; asking (someone else's listing) or answering (the seller's). */
function Questions({ listing, me, joined, t, dialogs }: { listing: Listing; me: MarketMe; joined: boolean; t: MarketT; dialogs: ReturnType<typeof useMarketDialogs>["dialogs"] }) {
  const titleId = useId();
  const questions = useQuestions(listing.id);
  // Questions are taken on a listing for sale or reserved; the seller answers while it is.
  const open = listing.own ? listing.own.status === "active" || listing.own.status === "committed" : true;
  return (
    <section className="card stack market-questions" aria-labelledby={titleId}>
      <h2 id={titleId}>{t("questions_title")}</h2>
      {questions.isError && !questions.data ? (
        <LoadError compact onRetry={() => void questions.refetch()} />
      ) : !questions.data ? (
        <div className="skeleton market-question-skeleton" aria-hidden="true" />
      ) : questions.data.length === 0 ? (
        <p className="muted">{listing.mine ? t("questions_none_own") : t("questions_none")}</p>
      ) : (
        <ul className="market-qa">
          {questions.data.map((q) => (
            <QuestionItem key={q.id} q={q} listing={listing} t={t} dialogs={dialogs} />
          ))}
        </ul>
      )}
      {!listing.mine && open && (joined ? <AskForm listing={listing} limit={me.limits.question} t={t} /> : (
        <p className="muted small">
          <Link to="/market/$id" params={{ id: "join" }} search={{ next: `/market/${listing.id}` } as never}>{t("join_needed")}</Link>
        </p>
      ))}
    </section>
  );
}

function QuestionItem({ q, listing, t, dialogs }: { q: Question; listing: Listing; t: MarketT; dialogs: ReturnType<typeof useMarketDialogs>["dialogs"] }) {
  const menu: MenuItem[] = q.mine
    ? []
    : [
        { label: t("menu_report_question"), onSelect: () => dialogs.report({ type: "question", id: q.id, title: t("report_question"), author: q.asker }) },
        ...(listing.mine || listing.seller ? [{ label: t("menu_block", { name: q.asker.displayName }), onSelect: () => dialogs.block(q.asker, false), danger: true }] : []),
      ];
  const answerMenu: MenuItem[] = listing.mine || !q.answer ? [] : [{ label: t("menu_report_answer"), onSelect: () => dialogs.report({ type: "answer", id: q.id, title: t("report_answer"), author: listing.seller }) }];
  return (
    <li className="market-q" data-question={q.id}>
      <div className="market-q-head">
        <p className="market-q-body">
          <span className="muted small">{t("asked_by", { name: q.asker.displayName })}</span>
          <br />
          {q.body}
        </p>
        <OverflowMenu label={t("menu_label")} items={menu} />
      </div>
      {q.state === "held" && <p className="muted small">{t("question_held")}</p>}
      {q.state === "hidden" && <p className="muted small">{t("question_hidden")}</p>}
      {q.answer ? (
        <div className="market-a">
          <p className="market-q-body">
            <span className="muted small">{t("answer_by_seller")}</span>
            <br />
            {q.answer}
          </p>
          <OverflowMenu label={t("menu_label")} items={answerMenu} />
        </div>
      ) : (
        listing.mine && listing.own && !listing.own.hidden && q.state === "visible" && <AnswerForm q={q} listingId={listing.id} t={t} />
      )}
    </li>
  );
}

function CountHint({ text, limit, hint, id, t }: { text: string; limit: number; hint: string; id: string; t: MarketT }) {
  const n = textLength(text);
  const over = n - limit;
  return (
    <span className="field-hint muted small" id={id}>
      {hint} {over > 0 ? <span className="market-over">{t("over", { n: over })}</span> : n > limit - 50 ? t("left", { n: limit - n }) : null}
    </span>
  );
}

function AskForm({ listing, limit, t }: { listing: Listing; limit: number; t: MarketT }) {
  const id = useId();
  const { ask } = useMarketActions();
  const [body, setBody] = useState("");
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const tooLong = textLength(body) > limit;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim() || tooLong) return setSaid({ ok: false, text: t(body.trim() ? "err_too_long" : "err_required") });
    ask.mutate(
      { listingId: listing.id, body },
      {
        onSuccess: () => {
          setBody("");
          setSaid({ ok: true, text: t("ask_done") });
        },
        onError: (err) => setSaid({ ok: false, text: t(errorKey(codeOf(err))) }),
      },
    );
  };
  return (
    <form className="stack-tight market-ask" onSubmit={submit} noValidate>
      <label className="field">
        <span>{t("ask_label")}</span>
        <textarea rows={2} value={body} onChange={(e) => setBody(e.target.value)} aria-describedby={`${id}-hint`} aria-invalid={tooLong || undefined} />
        <CountHint text={body} limit={limit} hint={t("ask_hint")} id={`${id}-hint`} t={t} />
      </label>
      {said && <p className={said.ok ? "notice" : "notice notice-error"} role={said.ok ? "status" : "alert"}>{said.text}</p>}
      <div>
        <button type="submit" className="button" disabled={ask.isPending || tooLong}>{ask.isPending ? t("sending") : t("ask_send")}</button>
      </div>
    </form>
  );
}

function AnswerForm({ q, listingId, t }: { q: Question; listingId: number; t: MarketT }) {
  const id = useId();
  const { answer } = useMarketActions();
  const [body, setBody] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return setProblem(t("err_required"));
    answer.mutate({ questionId: q.id, listingId, body }, { onError: (err) => setProblem(t(errorKey(codeOf(err)))) });
  };
  return (
    <form className="stack-tight market-ask" onSubmit={submit} noValidate>
      <label className="field">
        <span>{t("answer_label")}</span>
        <textarea rows={2} value={body} onChange={(e) => setBody(e.target.value)} aria-describedby={`${id}-hint`} />
        <span className="field-hint muted small" id={`${id}-hint`}>{t("own_answer_hint")}</span>
      </label>
      {problem && <p className="notice notice-error" role="alert">{problem}</p>}
      <div>
        <button type="submit" className="button" disabled={answer.isPending}>{answer.isPending ? t("sending") : t("answer_send")}</button>
      </div>
    </form>
  );
}

/** The listing's page after its seller was blocked from there: what happened, as the heading, and the way back. */
function BlockedNotice({ name }: { name: string }) {
  const router = useRouter();
  const { t } = useMarketT();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section className="screen stack market" data-screen="nav_market" data-state="blocked">
      <div className="card stack empty-state" role="status">
        <h1 className="title" ref={heading} tabIndex={-1}>{t("blocked_page", { name })}</h1>
        <p>{t("block_body")}</p>
        <Link to="/market" search={{}} onClick={goesBack(router, "/market")} className="button button-primary">{t("back_to_market")}</Link>
      </div>
    </section>
  );
}
