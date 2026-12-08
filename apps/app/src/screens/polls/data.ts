// Availability polls' data (module `polls`, build sheet item 1.3): the club's
// polls, one poll, and the three things a person does (answer, make one,
// close one). The rules (open or closed, the counts, the overlap order, whose
// names show) are the server's (packages/core/src/polls); the screens only
// show what comes back. Every change refreshes the list and the poll.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BodyOf, ResponseOf } from "@luvallplay/api/contract";
import type { AppKey } from "@luvallplay/i18n/app";
import { apiForClub } from "../../app.ts";
import { useCurrentClub, useWho } from "../../hooks.tsx";

export type PollList = ResponseOf<"polls.list">;
export type PollSummary = PollList["polls"][number];
export type Poll = ResponseOf<"polls.get">["poll"];
export type PollOption = Poll["options"][number];
export type Answer = NonNullable<PollOption["myAnswer"]>;
export const ANSWERS: readonly Answer[] = ["yes", "maybe", "no"];
export const ANSWER_KEY: Record<Answer, AppKey> = { yes: "polls_yes", maybe: "polls_maybe", no: "polls_no" };

/** The club whose polls these are, and whether it has the module on (no request is made while it doesn't). */
export function usePollsApi() {
  const who = useWho();
  const { current, slug, config } = useCurrentClub();
  const on = !!config && config.modules.includes("polls");
  return { slug: slug as string, on, known: !!config, ready: !!who && !!slug && !!current && on, api: apiForClub(current?.apiBase), who };
}

export function usePolls() {
  const { slug, ready, api, who } = usePollsApi();
  return useQuery({ queryKey: ["polls", slug, who], queryFn: ({ signal }) => api.polls.list({ club: slug }, { signal }), enabled: ready, staleTime: 15_000 });
}

export function usePoll(id: number | null) {
  const { slug, ready, api, who } = usePollsApi();
  return useQuery({
    queryKey: ["poll", slug, who, id],
    queryFn: ({ signal }) => api.polls.get({ club: slug, id: id as number }, { signal }),
    enabled: ready && id !== null,
    staleTime: 15_000,
  });
}

export function usePollActions(id: number | null) {
  const { slug, api, who } = usePollsApi();
  const queryClient = useQueryClient();
  const put = (data: ResponseOf<"polls.get">) => {
    queryClient.setQueryData(["poll", slug, who, data.poll.id], data);
    void queryClient.invalidateQueries({ queryKey: ["polls", slug, who] });
  };
  const vote = useMutation({ mutationFn: (v: { optionId: number; answer: Answer }) => api.polls.vote({ club: slug, id: id as number }, { votes: [v] }), onSuccess: put });
  const close = useMutation({ mutationFn: () => api.polls.close({ club: slug, id: id as number }, {}), onSuccess: put });
  const create = useMutation({ mutationFn: (body: BodyOf<"polls.create">) => api.polls.create({ club: slug }, body), onSuccess: put });
  return { vote, close, create };
}

/** The sentence for a refusal (the server's code), or the general one. */
export function errorKey(err: unknown): AppKey {
  const code = (err as { code?: string } | null)?.code ?? "";
  const known: Record<string, AppKey> = {
    title_required: "polls_err_title_required",
    title_too_long: "polls_err_title_too_long",
    too_few_options: "polls_err_too_few_options",
    too_many_options: "polls_err_too_many_options",
    option_invalid: "polls_err_option_invalid",
    option_in_past: "polls_err_option_in_past",
    duplicate_option: "polls_err_duplicate_option",
    end_before_start: "polls_err_end_before_start",
    capacity_invalid: "polls_err_capacity_invalid",
    closes_invalid: "polls_err_closes_invalid",
    closes_in_past: "polls_err_closes_in_past",
    closes_after_options: "polls_err_closes_after_options",
    poll_closed: "polls_err_poll_closed",
    option_started: "polls_err_option_started",
    forbidden: "polls_err_forbidden",
    not_member: "polls_err_not_member",
  };
  return known[code] ?? "polls_err_failed";
}
