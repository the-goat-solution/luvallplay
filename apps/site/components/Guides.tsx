// "What you can do" (build sheet 3.4) and the club setup kit (3.6). Words in
// lib/messages.ts, structure in lib/guides.ts. No numbers and no interface are
// drawn here: each feature is a line with an icon, and its chip comes from the
// availability list, so the page can't promise more than the platform has.
import { GuideCards } from "./GuideArticles";
import { Icon } from "./icons";
import { StatusChip } from "./Pages";
import { KIT_PATH, KIT_STEPS, PLAYBOOK, SHOTS, WYCD_SECTIONS, weakest } from "@/lib/guides";
import { t } from "@/lib/messages";
import { appUrl, ctaTarget, href } from "@/lib/site";
import { pick, type Content, type Lang } from "@/lib/types";

type P = { lang: Lang; content: Content };

export function WhatYouCanDo({ lang, content }: P) {
  const m = t(lang);
  const w = m.wycd;
  const start = ctaTarget("startClub", lang, content.settings);
  return (
    <div className="wrap page">
      <div className="page-head">
        <span className="label accent">{w.eyebrow}</span>
        <h1 className="h-page">{w.title}</h1>
        <p className="lead">{w.lead}</p>
        <div className="cta-row">
          <a className="btn btn-primary btn-lg" href={start.href} rel={start.external ? "noopener" : undefined}>{m.nav.startClub}</a>
          <a className="btn btn-secondary btn-lg" href={appUrl()}>{m.nav.logIn}</a>
        </div>
      </div>

      <aside className="card status-note guide-note" aria-labelledby="wycd-rollout">
        <p id="wycd-rollout" className="label muted">{w.rolloutTitle}</p>
        <p>{w.rolloutBody}</p>
        <a href={href(lang, "/availability")}>{w.all}</a>
      </aside>

      <div className="guide-sections">
        {WYCD_SECTIONS.map((s) => {
          const text = w.sections[s.id];
          const shot = SHOTS[s.id];
          return (
            <section key={s.id} className="card guide-sec" aria-labelledby={`wycd-${s.id}`}>
              <div className="guide-sec-head">
                <span className="ic-box"><Icon name={s.icon} size={26} /></span>
                <div>
                  <h2 id={`wycd-${s.id}`}>{text.title}</h2>
                  <p>{text.lead}</p>
                </div>
              </div>
              {shot ? <img src={shot.src} width={shot.width} height={shot.height} alt={pick(shot.alt, lang)} loading="lazy" style={{ maxWidth: "100%", height: "auto" }} /> : null}
              <ul className="guide-feat">
                {s.items.map(([id, keys]) => {
                  const item = text.items[id as keyof typeof text.items] as { name: string; body: string };
                  const state = weakest(content, keys);
                  return (
                    <li key={id}>
                      <h3>
                        {item.name}
                        {state ? <StatusChip item={state} lang={lang} /> : null}
                      </h3>
                      <p>{item.body}</p>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>

      <section className="help-group" aria-labelledby="wycd-playbook">
        <h2 id="wycd-playbook">{w.playbook.title}</h2>
        <p className="lead-sm">{w.playbook.lead}</p>
        <ol className="playbook">
          {PLAYBOOK.map(([id, icon]) => {
            const step = w.playbook.steps[id];
            return (
              <li key={id} className="card">
                <span className="label accent"><Icon name={icon} size={18} />{step.day}</span>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="help-group" aria-labelledby="wycd-next">
        <h2 id="wycd-next">{w.nextTitle}</h2>
        <p className="lead-sm">{w.nextBody}</p>
        <div className="cta-row">
          <a className="btn btn-primary btn-lg" href={href(lang, KIT_PATH)}>{w.ctaKit}</a>
          <a className="btn btn-secondary btn-lg" href={href(lang, "/find-a-club")}>{w.ctaFind}</a>
        </div>
      </section>

      <section className="help-group" aria-labelledby="wycd-guides">
        <h2 id="wycd-guides">{m.guides.title}</h2>
        <p className="lead-sm">{m.guides.lead}</p>
        <GuideCards lang={lang} />
      </section>
    </div>
  );
}

export function ClubSetupKit({ lang, content }: P) {
  const m = t(lang);
  const k = m.kit;
  const join = ctaTarget("startClub", lang, content.settings);
  return (
    <div className="wrap page">
      <div className="page-head">
        <span className="label accent">{k.eyebrow}</span>
        <h1 className="h-page">{k.title}</h1>
        <p className="lead">{k.lead}</p>
      </div>

      <section className="card psec" aria-labelledby="kit-before">
        <h2 id="kit-before">{k.beforeTitle}</h2>
        <ul className="ticks">
          {k.before.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
        <p><a href={join.href} rel={join.external ? "noopener" : undefined}>{m.nav.startClub}</a></p>
      </section>

      <ol className="steps">
        {KIT_STEPS.map((id, i) => {
          const step = k.steps[id];
          return (
            <li key={id} className="card step">
              <span className="step-n" aria-hidden="true">{i + 1}</span>
              <h2 id={`kit-${id}`}>{step.title}</h2>
              <div className="step-body">
                {step.body.map((line, j) => (
                  <p key={j}>{line}</p>
                ))}
              </div>
              <p className="step-done"><Icon name="check" size={20} strokeWidth={2.4} /><span><b>{k.doneLabel}:</b> {step.done}</span></p>
            </li>
          );
        })}
      </ol>

      <section className="card psec" aria-labelledby="kit-help">
        <h2 id="kit-help">{k.helpTitle}</h2>
        <p>{k.helpBody}</p>
        <p><a href={href(lang, "/contact")}>{k.helpLink}</a></p>
        <p><a href={href(lang, "/what-you-can-do")}>{k.nextLink}</a></p>
      </section>
    </div>
  );
}
