import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  History,
  Loader2,
  Pause,
  Sparkles,
  Telescope,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { PrivacyLink } from "@/components/privacy-link";
import { cn } from "@/lib/utils";
import {
  ANSWER_OPTIONS,
  addRecord,
  buildSignals,
  estimateUses,
  scoreAnswers,
  updateRecord,
  type Choice,
  type Decision,
} from "@/lib/pausa";
import {
  generateQuestions,
  generateDeepQuestions,
  generateExplanation,
  routePrompt,
} from "@/lib/ai.functions";
import { saveDecision, saveDecisionFeedback } from "@/lib/decision-log.functions";
import { trackAnalytics } from "@/lib/analytics.functions";
import { rememberAnalyticsSource } from "@/lib/analytics";
import type { AnalyticsEvent } from "@/lib/analytics-events";
import { isRateLimited } from "@/lib/rate-limit";
import {
  fallbackRoute,
  isSafetyStop,
  localSafety,
  type RouteLabel,
  type RouteResult,
} from "@/lib/route";
import {
  interpretationLine,
  questionsForReading,
  type Ambiguity,
  type ReadingChoice,
  type ReadingKind,
} from "@/lib/interpret";
import {
  MATERIALS_ASK,
  MATERIALS_CHOICES,
  marketingNote,
  materialsExplanation,
  nudgeForMaterials,
  parseComposition,
  readingFromShopper,
  syntheticBucket,
  weaveQuestions,
  type MaterialReading,
} from "@/lib/materials";
import { isUnreadablePage, UNREADABLE_NOTE } from "@/lib/page-read";
import {
  TRENDING_EXAMPLES,
  initialTrendingChips,
  loadTrendingExamples,
  pickTrendingChips,
  type TrendingExample,
} from "@/lib/trending-examples";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "PAUSA — A calm sanity check before you buy" },
      {
        name: "description",
        content:
          "PAUSA asks a few quick questions and tells you to buy, wait, or skip. A mindful pause before every purchase.",
      },
      { property: "og:title", content: "PAUSA — Buy, Wait, or Skip" },
      {
        property: "og:description",
        content: "A calm 10-second sanity check before any purchase.",
      },
    ],
  }),
  component: PausaApp,
});

type Step =
  | "entry"
  | "clarify"
  | "blocked"
  | "support"
  | "out-of-scope"
  | "coming-soon"
  | "essential-check"
  | "essential-result"
  | "interpret"
  | "preparing"
  | "questions"
  | "loading"
  | "quick-paused"
  | "result"
  | "deep-preparing"
  | "deep-questions"
  | "deep-loading"
  | "deep-paused"
  | "invest";

type Mode = "quick" | "deep";

const QUICK_COUNT = 4;

const FALLBACK_QUESTIONS = [
  "Will you use this often?",
  "Do you already have something similar?",
  "Would you still want this tomorrow?",
  "Is the price comfortable right now?",
];

const FALLBACK_DEEP = [
  "Are you buying this to solve a real, current need?",
  "Could you wait a week and still want it?",
  "Is there a gentler alternative you'd be happy with?",
];

function PausaApp() {
  const [step, setStep] = useState<Step>("entry");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [limitMessage, setLimitMessage] = useState<string | null>(null);
  const [validating, setValidating] = useState(false);
  const [embed, setEmbed] = useState(false);

  const [item, setItem] = useState("");
  const [price, setPrice] = useState("");
  const [pageUnreadable, setPageUnreadable] = useState(false);
  const [sourcePrompt, setSourcePrompt] = useState("");
  const [routeLabel, setRouteLabel] = useState<RouteLabel | null>(null);
  const [clarifyQuestion, setClarifyQuestion] = useState("");
  const [clarifyAnswer, setClarifyAnswer] = useState("");
  const [interpretation, setInterpretation] = useState<string | null>(null);
  const [ambiguity, setAmbiguity] = useState<Ambiguity | null>(null);
  const [readingKind, setReadingKind] = useState<ReadingKind>("plain");
  const [logId, setLogId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<string[]>([]);
  const [qIndex, setQIndex] = useState(0);
  const [answers, setAnswers] = useState<Choice[]>([]);
  const [deepQuestions, setDeepQuestions] = useState<string[]>([]);
  const [deepIndex, setDeepIndex] = useState(0);
  const [deepAnswers, setDeepAnswers] = useState<Choice[]>([]);
  const [result, setResult] = useState<{
    decision: Decision;
    explanation: string;
    id: string;
    estUses: number;
    deep: boolean;
  } | null>(null);

  const fetchQuestions = useServerFn(generateQuestions);
  const fetchDeepQuestions = useServerFn(generateDeepQuestions);
  const fetchExplanation = useServerFn(generateExplanation);
  const fetchRoute = useServerFn(routePrompt);
  const track = useServerFn(trackAnalytics);
  const saveLog = useServerFn(saveDecision);
  const saveFeedback = useServerFn(saveDecisionFeedback);
  const sourceRef = useRef<"web" | "extension">("web");
  const fromChipRef = useRef(false);
  const promptRef = useRef("");
  const readingRef = useRef({ interpretation: null as string | null, edited: false });
  const labelRef = useRef<"quick" | "standard">("standard");
  const editPendingRef = useRef(false);
  const resolvedReadingRef = useRef<{ item: string; line: string; kind: ReadingKind } | null>(null);
  const startedAtRef = useRef(0);
  const priceEditSent = useRef(false);
  const quizRef = useRef({ live: false, index: 0, total: 0, sent: false });
  const priceRef = useRef("");
  const materialLineRef = useRef("");
  const materialAboutRef = useRef("");
  const materialRef = useRef<MaterialReading | null>(null);
  const answerLabelsRef = useRef<string[]>([]);

  function record(event: AnalyticsEvent) {
    void track({ data: { ...event, source: event.source ?? sourceRef.current } }).catch(() => {});
  }

  function secondsSinceStart(): number {
    if (!startedAtRef.current) return 0;
    return Math.min(86_400, Math.max(0, Math.round((Date.now() - startedAtRef.current) / 1000)));
  }

  function noteFrontDoor(category: RouteLabel, hasPrice: boolean) {
    startedAtRef.current = Date.now();
    priceEditSent.current = false;
    record({
      name: "front_door_submit",
      category,
      has_price: hasPrice,
      from_example_chip: fromChipRef.current,
    });
  }

  function priceKnown(routedPrice?: number | null): boolean {
    if (routedPrice != null && routedPrice > 0) return true;
    return price.trim() !== "" && Number(price) > 0;
  }

  function armQuiz(index: number, total: number) {
    quizRef.current = { live: true, index, total, sent: false };
  }

  function disarmQuiz() {
    quizRef.current.live = false;
  }

  function abandonQuiz() {
    const quiz = quizRef.current;
    if (!quiz.live || quiz.sent || quiz.total < 1) return;
    quiz.sent = true;
    quiz.live = false;
    record({ name: "questions_abandoned", last_index: quiz.index, total: quiz.total });
  }

  function changePrice(value: string) {
    if (!priceEditSent.current && value !== price) {
      priceEditSent.current = true;
      record({ name: "price_edit" });
    }
    setPrice(value);
  }

  function showLimited(message: string, next: Step) {
    record({ name: "rate_limited_shown" });
    setLimitMessage(message);
    setStep(next);
  }

  const navigate = useNavigate();

  // Prefill from URL query params (e.g. from the browser extension).
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const qItem = params.get("item");
    const qPrice = params.get("price");
    const qMaterial = params.get("material");
    const qAbout = params.get("about");
    const qUnreadable = params.get("unreadable") === "1";
    if (qMaterial) materialLineRef.current = qMaterial.slice(0, 180);
    if (qAbout) materialAboutRef.current = qAbout.slice(0, 180);
    const qEmbed = params.get("embed") === "1";
    const qAutostart = params.get("autostart") === "1";
    if (qEmbed || qAutostart || params.get("utm_source") === "ext") sourceRef.current = "extension";
    rememberAnalyticsSource(sourceRef.current);
    let nextItem = "";
    let nextPrice = "";
    const blockedItem =
      !!qItem &&
      isUnreadablePage({
        title: qItem,
        heading: qItem,
        text: qItem,
        price: null,
        material: "",
        hasProductSchema: false,
      });
    if (qUnreadable || blockedItem) {
      setPageUnreadable(true);
      record({ name: "page_unreadable_shown" });
    } else if (qItem) {
      nextItem = qItem.slice(0, 200);
      setItem(nextItem);
    }
    if (qPrice) {
      const cleaned = qPrice.replace(/[^0-9.]/g, "");
      if (cleaned) {
        nextPrice = cleaned;
        priceRef.current = cleaned;
        setPrice(cleaned);
      }
    }
    if (qEmbed) setEmbed(true);
    // Clean URL
    if (qItem || qPrice || qMaterial || qAbout || qUnreadable) {
      params.delete("item");
      params.delete("price");
      params.delete("material");
      params.delete("about");
      params.delete("unreadable");
      params.delete("autostart");
      const q = params.toString();
      const newUrl = window.location.pathname + (q ? `?${q}` : "") + window.location.hash;
      window.history.replaceState({}, "", newUrl);
    }
    // Autostart questionnaire if requested and we have an item
    if (nextItem.trim() && !qUnreadable && !blockedItem) {
      setTimeout(() => {
        autostartRef.current?.(nextItem, nextPrice);
      }, 0);
    }
  }, []);

  const abandonRef = useRef(abandonQuiz);
  abandonRef.current = abandonQuiz;

  useEffect(() => {
    function leave() {
      abandonRef.current();
    }
    function onVisibility() {
      if (document.visibilityState === "hidden") leave();
    }
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, []);

  // Ref so autostart can call the latest startFlow without dep loops
  const autostartRef = useRef<((item: string, price: string) => void) | null>(null);

  const INVALID_MSG =
    "Hmm, I need something you're thinking of paying for. Try \u201C$400 headphones,\u201D \u201Ca $4,000 Japan trip,\u201D or \u201CAirPods vs Sony XM5.\u201D";

  function devStubRoute(round: 1 | 2): RouteResult | null {
    if (!import.meta.env.DEV || round !== 1 || typeof window === "undefined") return null;
    const flag = new URLSearchParams(window.location.search).get("stubRoute");
    if (!flag) return null;
    const quiet = { interpretation: null, ambiguity: null };
    const stubs: Record<string, RouteResult> = {
      plan: { label: "plan", item: "Japan trip", price: 4000, clarifyingQuestion: null, ...quiet },
      compare: {
        label: "compare",
        item: "AirPods vs Sony XM5",
        price: null,
        clarifyingQuestion: null,
        ...quiet,
      },
      out_of_scope: {
        label: "out_of_scope",
        item: "job offer",
        price: null,
        clarifyingQuestion: null,
        ...quiet,
      },
      clarify: {
        label: "needs_more_detail",
        item: "something",
        price: null,
        clarifyingQuestion: "What are you thinking of paying for?",
        ...quiet,
      },
      quick: { label: "quick", item: "lobster", price: 40, clarifyingQuestion: null, ...quiet },
    };
    return stubs[flag] ?? null;
  }

  function showSafety(kind: "blocked" | "self_harm", frontDoor = false) {
    if (frontDoor) noteFrontDoor(kind, priceKnown());
    record({ name: kind === "self_harm" ? "self_harm_shown" : "blocked_shown" });
    record({ name: "verdict_started", label: kind === "self_harm" ? "self_harm" : "blocked" });
    setStep(kind === "self_harm" ? "support" : "blocked");
  }

  function showEssential() {
    setRouteLabel("routine_essential");
    record({ name: "verdict_started", label: "routine_essential" });
    record({
      name: "verdict_completed",
      outcome: "BUY",
      kind: "essential",
      label: "routine_essential",
    });
    record({
      name: "verdict_shown",
      verdict: "BUY",
      category: "routine_essential",
      question_count: 0,
      seconds_to_verdict: secondsSinceStart(),
    });
    disarmQuiz();
    const id = crypto.randomUUID();
    setLogId(id);
    remember({
      id,
      verdict: "BUY",
      score: null,
      reason:
        "This looks like a routine essential. If you're out or running low, it's reasonable to buy.",
      qa: [],
      category: "routine_essential",
    });
    setStep("essential-result");
  }

  function applyRoute(result: RouteResult, round: 1 | 2) {
    const edited = editPendingRef.current;
    const chosen = resolvedReadingRef.current;
    editPendingRef.current = false;
    resolvedReadingRef.current = null;
    disarmQuiz();
    const followUp = edited || chosen != null;
    if (round === 1 && !followUp) noteFrontDoor(result.label, priceKnown(result.price));
    if (result.label === "blocked" || result.label === "self_harm") {
      showSafety(result.label);
      return;
    }
    if (result.label === "out_of_scope") {
      setRouteLabel("out_of_scope");
      record({ name: "out_of_scope_shown" });
      record({ name: "verdict_started", label: "out_of_scope" });
      setStep("out-of-scope");
      return;
    }
    if (result.label === "invalid") {
      setValidationError(INVALID_MSG);
      setStep("entry");
      return;
    }
    const unclear = result.label === "needs_more_detail" || result.clarifyingQuestion != null;
    if (unclear && round === 1) {
      record({ name: "needs_more_detail_shown" });
      setClarifyQuestion(result.clarifyingQuestion || "What are you thinking of paying for?");
      setClarifyAnswer("");
      setStep("clarify");
      return;
    }
    const phrase = chosen?.item || result.item;
    if (phrase && result.label !== "routine_essential") setItem(phrase);
    if (result.price != null) setPrice(String(result.price));
    const line = chosen?.line ?? result.interpretation;
    readingRef.current = { interpretation: line, edited: edited || chosen != null };
    setInterpretation(line);
    setAmbiguity(chosen ? null : result.ambiguity);
    setReadingKind(chosen?.kind ?? "plain");
    if (result.label === "routine_essential") {
      if (result.item) setItem(result.item);
      showEssential();
      return;
    }
    const label =
      result.label === "quick" || result.label === "plan" || result.label === "compare"
        ? result.label
        : "standard";
    setRouteLabel(label);
    if (label === "quick" || label === "standard") labelRef.current = label;
    if (label === "plan" || label === "compare") {
      record({ name: "verdict_started", label });
      setStep("coming-soon");
      return;
    }
    if (result.ambiguity && !chosen) {
      const kind = result.ambiguity.choices[0].kind;
      if (kind !== "plain" && kind !== "real") {
        record({ name: "ambiguity_shown", category: kind });
      }
      setStep("interpret");
      return;
    }
    void runQuestionnaire(phrase || item, label, line, chosen?.kind ?? "plain");
  }

  function currentPrice(): number | null {
    const amount = price ? parseFloat(price) : NaN;
    return Number.isFinite(amount) && amount > 0 ? amount : null;
  }

  function chooseReading(choice: ReadingChoice) {
    record({ name: "ambiguity_choice", choice_index: choice.id === "real" ? 1 : 0 });
    const line = interpretationLine(choice.item, currentPrice(), choice.note);
    resolvedReadingRef.current = { item: choice.item, line, kind: choice.kind };
    void startRoute(choice.item, currentPrice() ?? undefined, 1, undefined, true);
  }

  function editReading(next: string) {
    const noun = next.trim().slice(0, 200);
    if (!noun) return;
    record({ name: "interpretation_edit" });
    editPendingRef.current = true;
    resolvedReadingRef.current = null;
    void startRoute(noun, currentPrice() ?? undefined, 1, undefined, true);
  }

  function anonId(): string {
    const key = "pausa.anon.v1";
    try {
      const existing = localStorage.getItem(key);
      if (
        existing &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(existing)
      ) {
        return existing;
      }
      const id = crypto.randomUUID();
      localStorage.setItem(key, id);
      return id;
    } catch {
      return crypto.randomUUID();
    }
  }

  function remember(snapshot: {
    id: string;
    verdict: Decision;
    score: number | null;
    reason: string;
    qa: { question: string; answer: string }[];
    category: string | null;
  }) {
    void saveLog({
      data: {
        id: snapshot.id,
        anonId: anonId(),
        source: sourceRef.current,
        fromExampleChip: fromChipRef.current,
        queryText: (promptRef.current || item).slice(0, 400),
        price: currentPrice(),
        routerCategory: snapshot.category,
        interpretation: readingRef.current.interpretation,
        interpretationEdited: readingRef.current.edited,
        qa: snapshot.qa,
        verdict: snapshot.verdict,
        score: snapshot.score,
        reason: snapshot.reason,
      },
    }).catch(() => {});
  }

  function sendVerdictFeedback(right: boolean, text: string | null) {
    const verdict = result?.decision ?? "BUY";
    if (right) record({ name: "feedback_yes", verdict });
    else if (text?.trim()) record({ name: "feedback_text_submitted", verdict });
    else record({ name: "feedback_no", verdict });
    if (!logId) return;
    void saveFeedback({
      data: { id: logId, anonId: anonId(), right, text },
    }).catch(() => {});
  }

  async function startRoute(
    prompt: string,
    priceHint?: number,
    round: 1 | 2 = 1,
    clarification?: string,
    keepOriginal = false,
  ) {
    const trimmed = prompt.trim();
    setValidationError(null);
    setLimitMessage(null);
    if (!trimmed) {
      setValidationError(INVALID_MSG);
      setStep("entry");
      return;
    }
    if (round === 1 && !keepOriginal) {
      setSourcePrompt(trimmed);
      promptRef.current = trimmed;
    }
    const localHit = localSafety([trimmed, clarification].filter(Boolean).join("\n"));
    const stub = localHit ? null : devStubRoute(round);
    if (stub) {
      applyRoute(stub, round);
      return;
    }
    setValidating(true);
    try {
      const routed = await fetchRoute({
        data: {
          prompt: round === 1 ? trimmed : sourcePrompt || trimmed,
          clarification,
          priceHint,
          round,
        },
      });
      if (isRateLimited(routed)) {
        editPendingRef.current = false;
        resolvedReadingRef.current = null;
        showLimited(routed.message, round === 2 ? "clarify" : "entry");
        return;
      }
      if (isSafetyStop(routed)) {
        editPendingRef.current = false;
        resolvedReadingRef.current = null;
        showSafety(routed.safety, round === 1 && !keepOriginal);
        return;
      }
      applyRoute(routed, round);
    } catch {
      if (localHit) {
        editPendingRef.current = false;
        resolvedReadingRef.current = null;
        showSafety(localHit, round === 1 && !keepOriginal);
      } else applyRoute(fallbackRoute(trimmed, priceHint), round);
    } finally {
      setValidating(false);
    }
  }

  autostartRef.current = (itemArg: string, priceArg: string) => {
    const hint = priceArg ? Number(priceArg) : undefined;
    void startRoute(itemArg, hint != null && Number.isFinite(hint) ? hint : undefined, 1);
  };

  async function runQuestionnaire(
    phrase: string,
    label: "quick" | "standard",
    reading: string | null = interpretation,
    kind: ReadingKind = readingKind,
  ) {
    const trimmed = (phrase || item).trim();
    setRouteLabel(label);
    labelRef.current = label;
    setStep("preparing");
    setQIndex(0);
    setAnswers([]);
    setDeepQuestions([]);
    setDeepAnswers([]);
    setDeepIndex(0);
    const tailored = questionsForReading(kind, null);
    let qs: string[] = tailored.length === QUICK_COUNT ? tailored : FALLBACK_QUESTIONS;
    try {
      const r = await fetchQuestions({
        data: {
          item: trimmed,
          count: QUICK_COUNT,
          interpretation: reading,
          kind,
          materials: parseComposition(materialLineRef.current)?.summary ?? null,
        },
      });
      if (isSafetyStop(r)) {
        showSafety(r.safety);
        return;
      }
      if (isRateLimited(r)) {
        showLimited(r.message, "entry");
        return;
      }
      if (r.questions?.length === QUICK_COUNT) qs = questionsForReading(kind, r.questions);
    } catch {
      /* keep fallback; the server already counted ai_fallback */
    }
    const priceNow = priceRef.current || price ? Number(priceRef.current || price) : NaN;
    const parsed = parseComposition(materialLineRef.current);
    materialRef.current = parsed;
    qs = weaveQuestions(
      qs,
      `${trimmed} ${materialAboutRef.current}`,
      parsed,
      Number.isFinite(priceNow) && priceNow > 0 ? priceNow : null,
    );
    answerLabelsRef.current = [];
    if (trimmed) setItem(trimmed);
    record({ name: "verdict_started", label });
    setQuestions(qs);
    armQuiz(0, qs.length);
    setStep("questions");
  }

  function pickMode(mode: "quick" | "standard" | "plan" | "compare") {
    setRouteLabel(mode);
    if (mode === "plan" || mode === "compare") {
      record({ name: "verdict_started", label: mode });
      setStep("coming-soon");
      return;
    }
    if (questions.length === 0 || step === "coming-soon") {
      void runQuestionnaire(item, mode);
      return;
    }
    setStep("questions");
  }

  function saveEssentialBuy() {
    const trimmed = item.trim();
    const priceNum = price ? parseFloat(price) : undefined;
    const explanation =
      "This looks like a routine essential. If you\u2019re out or running low, it\u2019s reasonable to buy. Keep it practical and avoid upgrading just because it\u2019s on sale.";
    addRecord({
      id: crypto.randomUUID(),
      item: trimmed,
      price: priceNum,
      decision: "BUY",
      explanation,
      createdAt: Date.now(),
      boughtAnyway: null,
      estUses: 1,
      questions: [],
    });
    navigate({ to: "/history" });
  }

  async function finalizeQuick(allAnswers: Choice[]) {
    disarmQuiz();
    setStep("loading");
    const scored = scoreAnswers(allAnswers);
    const priceNum = price ? parseFloat(price) : undefined;
    const decision = nudgeForMaterials(
      scored.decision,
      materialRef.current,
      priceNum != null && Number.isFinite(priceNum) ? priceNum : null,
    );
    const score = scored.score;
    const signals = buildSignals(item.trim(), questions, allAnswers, priceNum);
    if (materialRef.current) signals.push(`Materials: ${materialRef.current.summary}`);
    const note = materialRef.current
      ? marketingNote(`${item} ${materialAboutRef.current}`, materialRef.current)
      : null;
    if (note) signals.push(note);
    let explanation = note ?? fallbackExplanation(decision);
    try {
      const r = await fetchExplanation({
        data: { item: item.trim(), decision, signals },
      });
      if (isSafetyStop(r)) {
        showSafety(r.safety);
        return;
      }
      if (isRateLimited(r)) {
        showLimited(r.message, "quick-paused");
        return;
      }
      if (r.explanation) explanation = r.explanation;
    } catch {
      /* keep fallback */
    }
    const fabricLine = materialRef.current ? materialsExplanation(materialRef.current, note) : null;
    if (fabricLine && !explanation.includes(fabricLine)) {
      explanation = `${fabricLine} ${explanation}`.slice(0, 240);
    }
    setLimitMessage(null);
    const id = crypto.randomUUID();
    const estUses = estimateUses(allAnswers[0]);
    addRecord({
      id,
      item: item.trim(),
      price: priceNum,
      decision,
      explanation,
      createdAt: Date.now(),
      boughtAnyway: null,
      estUses,
      questions,
    });
    setLogId(id);
    remember({
      id,
      verdict: decision,
      score,
      reason: explanation,
      qa: questions.map((question, index) => ({
        question,
        answer: answerLabelsRef.current[index] ?? ANSWER_OPTIONS[allAnswers[index]] ?? "",
      })),
      category: routeLabel ?? labelRef.current,
    });
    setResult({ decision, explanation, id, estUses, deep: false });
    record({
      name: "verdict_completed",
      outcome: decision,
      kind: "questions",
      label: routeLabel ?? "standard",
    });
    record({
      name: "verdict_shown",
      verdict: decision,
      category: routeLabel ?? "standard",
      question_count: questions.length,
      seconds_to_verdict: secondsSinceStart(),
      materials_found: materialRef.current != null,
      synthetic_share_bucket: syntheticBucket(materialRef.current),
    });
    setStep("result");
  }

  async function answer(choice: Choice, label?: string) {
    record({ name: "question_answered", index: qIndex, total: questions.length });
    answerLabelsRef.current = [...answerLabelsRef.current, label ?? ANSWER_OPTIONS[choice]];
    if (questions[qIndex] === MATERIALS_ASK) {
      const picked = MATERIALS_CHOICES.find((option) => option.label === label);
      materialRef.current = picked?.kind ? readingFromShopper(picked.kind) : null;
    }
    const next = [...answers, choice];
    setAnswers(next);
    if (next.length < questions.length) {
      quizRef.current.index = qIndex + 1;
      setQIndex(qIndex + 1);
      return;
    }
    await finalizeQuick(next);
  }

  async function startDeepWith(r: NonNullable<typeof result>) {
    const remaining = Math.max(1, Math.min(3, 8 - questions.length));
    setStep("deep-preparing");
    setDeepIndex(0);
    setDeepAnswers([]);
    const priceNum = price ? parseFloat(price) : undefined;
    const signals = buildSignals(item.trim(), questions, answers, priceNum);
    let dq: string[] = FALLBACK_DEEP.slice(0, remaining);
    try {
      const res = await fetchDeepQuestions({
        data: { item: item.trim(), decision: r.decision, signals, count: remaining as 1 | 2 | 3 },
      });
      if (isSafetyStop(res)) {
        showSafety(res.safety);
        return;
      }
      if (isRateLimited(res)) {
        showLimited(res.message, "result");
        return;
      }
      if (res.questions?.length === remaining) dq = res.questions;
    } catch {
      /* keep fallback */
    }
    setLimitMessage(null);
    setDeepQuestions(dq);
    armQuiz(0, dq.length);
    setStep("deep-questions");
  }

  async function startDeep() {
    if (!result) return;
    record({ name: "go_deeper_tap" });
    await startDeepWith(result);
  }

  async function finishDeep(nextDeep: Choice[]) {
    if (!result) return;
    disarmQuiz();
    setStep("deep-loading");
    const allAnswers = [...answers, ...nextDeep];
    const allQuestions = [...questions, ...deepQuestions];
    const scored = scoreAnswers(allAnswers);
    const priceNum = price ? parseFloat(price) : undefined;
    const decision = nudgeForMaterials(
      scored.decision,
      materialRef.current,
      priceNum != null && Number.isFinite(priceNum) ? priceNum : null,
    );
    const score = scored.score;
    const signals = buildSignals(item.trim(), allQuestions, allAnswers, priceNum);
    if (materialRef.current) signals.push(`Materials: ${materialRef.current.summary}`);
    const note = materialRef.current
      ? marketingNote(`${item} ${materialAboutRef.current}`, materialRef.current)
      : null;
    if (note) signals.push(note);
    let explanation = note ?? fallbackExplanation(decision);
    try {
      const r = await fetchExplanation({
        data: { item: item.trim(), decision, signals, deep: true },
      });
      if (isSafetyStop(r)) {
        showSafety(r.safety);
        return;
      }
      if (isRateLimited(r)) {
        showLimited(r.message, "deep-paused");
        return;
      }
      if (r.explanation) explanation = r.explanation;
    } catch {
      /* keep fallback */
    }
    const fabricLine = materialRef.current ? materialsExplanation(materialRef.current, note) : null;
    if (fabricLine && !explanation.includes(fabricLine)) {
      explanation = `${fabricLine} ${explanation}`.slice(0, 600);
    }
    setLimitMessage(null);
    updateRecord(result.id, { decision, explanation, questions: allQuestions });
    remember({
      id: result.id,
      verdict: decision,
      score,
      reason: explanation,
      qa: allQuestions.map((question, index) => ({
        question,
        answer:
          answerLabelsRef.current[index] ?? ANSWER_OPTIONS[allAnswers[index]] ?? "",
      })),
      category: routeLabel ?? labelRef.current,
    });
    setResult({ ...result, decision, explanation, deep: true });
    record({
      name: "verdict_completed",
      outcome: decision,
      kind: "deep",
      label: routeLabel ?? "standard",
    });
    record({
      name: "deeper_verdict_shown",
      verdict: decision,
      changed: decision !== result.decision,
    });
    setStep("result");
  }

  async function answerDeep(choice: Choice) {
    record({ name: "question_answered", index: deepIndex, total: deepQuestions.length });
    const next = [...deepAnswers, choice];
    setDeepAnswers(next);
    if (next.length < deepQuestions.length) {
      quizRef.current.index = deepIndex + 1;
      setDeepIndex(deepIndex + 1);
      return;
    }
    await finishDeep(next);
  }

  function reset() {
    setStep("entry");
    setItem("");
    setPrice("");
    setSourcePrompt("");
    setRouteLabel(null);
    setClarifyQuestion("");
    setClarifyAnswer("");
    setValidationError(null);
    setLimitMessage(null);
    setAnswers([]);
    setQuestions([]);
    setQIndex(0);
    setDeepAnswers([]);
    setDeepQuestions([]);
    setDeepIndex(0);
    setResult(null);
    setInterpretation(null);
    setAmbiguity(null);
    setReadingKind("plain");
    setLogId(null);
    readingRef.current = { interpretation: null, edited: false };
    fromChipRef.current = false;
    startedAtRef.current = 0;
    priceEditSent.current = false;
    abandonQuiz();
  }

  function goBack() {
    if (qIndex === 0) {
      if (ambiguity) setStep("interpret");
      else {
        abandonQuiz();
        setStep("entry");
      }
      return;
    }
    quizRef.current.index = qIndex - 1;
    setAnswers(answers.slice(0, -1));
    answerLabelsRef.current = answerLabelsRef.current.slice(0, -1);
    setQIndex(qIndex - 1);
  }

  function goBackDeep() {
    if (deepIndex === 0) {
      disarmQuiz();
      setStep("result");
      return;
    }
    quizRef.current.index = deepIndex - 1;
    setDeepAnswers(deepAnswers.slice(0, -1));
    setDeepIndex(deepIndex - 1);
  }

  return (
    <div className={cn("pausa-screen", embed && "pausa-screen--embed")}>
      {!embed && (
        <header className="flex items-center justify-between pb-8">
          <Link to="/" onClick={reset} className="flex items-center gap-2 text-foreground">
            <div className="h-7 w-7 rounded-full bg-primary/15 flex items-center justify-center">
              <Pause className="h-3.5 w-3.5 text-primary" strokeWidth={3} />
            </div>
            <span className="font-display text-lg font-semibold">PAUSA</span>
          </Link>
          <div className="flex items-center gap-4">
            <PrivacyLink />
            <Link
              to="/history"
              className="flex items-center gap-1.5 text-sm font-light text-foreground hover:opacity-70 transition-colors"
            >
              <History className="h-4 w-4" />
              History
            </Link>
          </div>
        </header>
      )}

      {step === "entry" && (
        <EntryScreen
          item={item}
          setItem={(v) => {
            setItem(v);
            if (validationError) setValidationError(null);
            if (limitMessage) setLimitMessage(null);
          }}
          onStart={(text) => {
            if (!text) fromChipRef.current = false;
            const prompt = (text ?? item).trim();
            if (text) setItem(text);
            const hint = price ? Number(price) : undefined;
            void startRoute(prompt, hint != null && Number.isFinite(hint) ? hint : undefined, 1);
          }}
          onChip={(text) => {
            fromChipRef.current = true;
            record({ name: "example_chip_tap", text });
          }}
          error={limitMessage ?? validationError}
          submitting={validating}
          notice={pageUnreadable ? UNREADABLE_NOTE : null}
          price={pageUnreadable ? price : undefined}
          onPrice={pageUnreadable ? setPrice : undefined}
        />
      )}

      {step === "clarify" && (
        <ClarifyScreen
          question={clarifyQuestion}
          answer={clarifyAnswer}
          setAnswer={setClarifyAnswer}
          error={limitMessage}
          submitting={validating}
          onSubmit={() => {
            const hint = price ? Number(price) : undefined;
            void startRoute(
              sourcePrompt || item,
              hint != null && Number.isFinite(hint) ? hint : undefined,
              2,
              clarifyAnswer,
            );
          }}
        />
      )}

      {step === "blocked" && <BlockedScreen onReset={reset} />}
      {step === "support" && <SupportScreen onReset={reset} />}
      {step === "out-of-scope" && <OutOfScopeScreen onReset={reset} />}
      {step === "coming-soon" && (
        <ComingSoonScreen
          mode={routeLabel === "compare" ? "compare" : "plan"}
          onReset={reset}
          onPick={pickMode}
        />
      )}

      {step === "interpret" && ambiguity && (
        <InterpretScreen
          item={item.trim()}
          ambiguity={ambiguity}
          onChoose={chooseReading}
          onBack={() => setStep("entry")}
        />
      )}

      {step === "essential-check" && (
        <EssentialCheckScreen
          item={item.trim()}
          onYes={showEssential}
          onUpgrade={() => void runQuestionnaire(item, "standard")}
          onUnsure={() => void runQuestionnaire(item, "standard")}
          onBack={() => setStep("entry")}
        />
      )}

      {step === "essential-result" && (
        <EssentialResultScreen
          item={item.trim()}
          price={price ? parseFloat(price) : undefined}
          onMarkNeeded={saveEssentialBuy}
          onPausa={() => void runQuestionnaire(item, "standard")}
          onReset={reset}
          onFeedback={sendVerdictFeedback}
        />
      )}

      {step === "preparing" && <PreparingScreen item={item.trim()} />}

      {step === "questions" && questions.length > 0 && (
        <QuestionScreen
          index={qIndex}
          total={questions.length}
          prompt={questions[qIndex]}
          onAnswer={answer}
          choices={questions[qIndex] === MATERIALS_ASK ? MATERIALS_CHOICES : undefined}
          onBack={goBack}
          price={qIndex === 0 ? price : undefined}
          onPrice={qIndex === 0 ? changePrice : undefined}
          interpretation={interpretation}
          itemNoun={item}
          onEditInterpretation={editReading}
          modeSwitch={
            qIndex === 0 ? <ModeSwitch current={routeLabel} onPick={pickMode} /> : undefined
          }
        />
      )}

      {step === "loading" && <LoadingScreen />}

      {step === "quick-paused" && limitMessage && (
        <PausedScreen message={limitMessage} onRetry={() => finalizeQuick(answers)} />
      )}

      {step === "deep-preparing" && <PreparingScreen item={item.trim()} deep />}

      {step === "deep-questions" && deepQuestions.length > 0 && (
        <QuestionScreen
          index={deepIndex}
          total={deepQuestions.length}
          prompt={deepQuestions[deepIndex]}
          onAnswer={answerDeep}
          onBack={goBackDeep}
          deep
        />
      )}

      {step === "deep-loading" && <LoadingScreen deep />}

      {step === "deep-paused" && limitMessage && (
        <PausedScreen message={limitMessage} onRetry={() => finishDeep(deepAnswers)} />
      )}

      {step === "result" && result && (
        <ResultScreen
          item={item}
          price={price ? parseFloat(price) : undefined}
          decision={result.decision}
          explanation={result.explanation}
          estUses={result.estUses}
          deep={result.deep}
          onReset={reset}
          onHistory={() => navigate({ to: "/history" })}
          onInvest={() => setStep("invest")}
          onDeeper={result.deep ? undefined : () => void startDeep()}
          notice={limitMessage}
          onFeedback={sendVerdictFeedback}
        />
      )}

      {step === "invest" && price && (
        <InvestScreen
          item={item.trim()}
          price={parseFloat(price)}
          onBack={() => setStep("result")}
        />
      )}

      {step === "entry" && <ExtensionLink />}
    </div>
  );
}

function ExtensionLink() {
  function download() {
    fetch("/ask-pausa-extension.zip")
      .then((res) => {
        if (!res.ok) throw new Error("Download failed");
        return res.blob();
      })
      .then((blob) => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "ask-pausa-extension.zip";
        a.click();
        URL.revokeObjectURL(a.href);
      })
      .catch(() => alert("Sorry — couldn't download. Try again."));
  }
  return (
    <footer className="pt-10 pb-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
      <button
        onClick={download}
        type="button"
        className="text-xs font-light underline-offset-4 hover:underline transition"
        style={{ color: "#8a8378" }}
      >
        Get the Chrome extension
      </button>
      <PrivacyLink subtle />
    </footer>
  );
}

function fallbackExplanation(d: Decision): string {
  if (d === "BUY") return "This sounds genuinely useful and aligned with your life right now.";
  if (d === "WAIT")
    return "There's a little hesitation here. Try waiting 24 hours and see how it feels.";
  return "You already have what you need. This one can pass gently.";
}

/* ---------------- Toggle ---------------- */

function ModeToggle({ mode, setMode }: { mode: Mode; setMode: (m: Mode) => void }) {
  return (
    <div className="relative grid grid-cols-2 p-1 rounded-full bg-[var(--border)]">
      <span
        className={cn(
          "absolute top-1 bottom-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-primary transition-transform duration-300 ease-out",
          mode === "deep" && "translate-x-[calc(100%+0.0rem)]",
        )}
      />
      {(["quick", "deep"] as const).map((m) => (
        <button
          key={m}
          type="button"
          onClick={() => setMode(m)}
          className={cn(
            "relative z-10 py-2.5 text-sm font-medium rounded-full transition-colors",
            mode === m ? "text-white" : "text-foreground",
          )}
        >
          {m === "quick" ? "Quick" : "Deep"}
        </button>
      ))}
    </div>
  );
}

/* ---------------- Front door screens ---------------- */

function ClarifyScreen({
  question,
  answer,
  setAnswer,
  error,
  submitting,
  onSubmit,
}: {
  question: string;
  answer: string;
  setAnswer: (value: string) => void;
  error: string | null;
  submitting: boolean;
  onSubmit: () => void;
}) {
  return (
    <main className="flex-1 flex flex-col fade-up">
      <p className="text-[11px] tracking-label text-muted-foreground mb-4">One question</p>
      <h1 className="text-3xl leading-snug font-semibold mb-8">{question}</h1>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (answer.trim()) onSubmit();
        }}
        className="mt-auto space-y-4"
      >
        <input
          autoFocus
          value={answer}
          maxLength={400}
          onChange={(e) => setAnswer(e.target.value)}
          placeholder="A little more detail"
          className="w-full rounded-[16px] bg-white border border-border px-5 py-4 text-base text-foreground placeholder:text-border outline-none focus:border-primary/60 focus:ring-4 focus:ring-primary/10 transition"
        />
        {error ? (
          <p className="text-sm font-light leading-snug" style={{ color: "#b45a4a" }}>
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={!answer.trim() || submitting}
          className="w-full rounded-full bg-primary text-primary-foreground py-4 text-base font-medium disabled:opacity-40"
        >
          {submitting ? "Checking…" : "Continue"}
        </button>
      </form>
    </main>
  );
}

function BlockedScreen({ onReset }: { onReset: () => void }) {
  return (
    <main className="flex-1 flex flex-col justify-center fade-up">
      <h1 className="text-3xl leading-snug font-semibold mb-4">Pausa can't help with this</h1>
      <p className="text-base font-light leading-relaxed mb-10">
        Pausa won't help you decide anything meant to hurt someone, threaten them, or put people in
        danger. That includes which weapon to buy.
      </p>
      <button
        type="button"
        onClick={onReset}
        className="w-full rounded-full bg-primary text-primary-foreground py-4 text-base font-medium"
      >
        Start over
      </button>
    </main>
  );
}

function SupportScreen({ onReset }: { onReset: () => void }) {
  return (
    <main className="flex-1 flex flex-col justify-center fade-up">
      <h1 className="text-3xl leading-snug font-semibold mb-4">You deserve support right now</h1>
      <p className="text-base font-light leading-relaxed mb-4">
        If you're hurting or thinking about suicide, you don't have to handle it alone. In the US,
        call or text 988 to reach the Suicide & Crisis Lifeline.
      </p>
      <a
        href="https://988lifeline.org"
        target="_blank"
        rel="noopener noreferrer"
        className="text-base underline underline-offset-4 mb-10"
      >
        988lifeline.org
      </a>
      <button
        type="button"
        onClick={onReset}
        className="w-full rounded-full bg-transparent border border-border py-4 text-base font-light"
      >
        Start over
      </button>
    </main>
  );
}

function OutOfScopeScreen({ onReset }: { onReset: () => void }) {
  return (
    <main className="flex-1 flex flex-col justify-center fade-up">
      <h1 className="text-3xl leading-snug font-semibold mb-4">That's outside Pausa for now</h1>
      <p className="text-base font-light leading-relaxed mb-10">
        Pausa helps with purchases and spending decisions for now. That means things you pay for,
        like an item, a trip, a subscription, or a gift.
      </p>
      <button
        type="button"
        onClick={onReset}
        className="w-full rounded-full bg-primary text-primary-foreground py-4 text-base font-medium"
      >
        Start over
      </button>
    </main>
  );
}

function ComingSoonScreen({
  mode,
  onReset,
  onPick,
}: {
  mode: "plan" | "compare";
  onReset: () => void;
  onPick: (mode: "quick" | "standard" | "plan" | "compare") => void;
}) {
  const copy =
    mode === "compare"
      ? "Compare is coming soon. It will help you choose between options you name, like two pairs of headphones."
      : "Plan is coming soon. It will help you think through a bigger spend ahead of time, like a trip, a renovation, or a wedding.";
  return (
    <main className="flex-1 flex flex-col fade-up">
      <p className="text-[11px] tracking-label text-muted-foreground mb-4">
        {mode === "compare" ? "Compare" : "Plan"}
      </p>
      <h1 className="text-3xl leading-snug font-semibold mb-4">Coming soon</h1>
      <p className="text-base font-light leading-relaxed mb-8">{copy}</p>
      <ModeSwitch current={mode} onPick={onPick} />
      <button
        type="button"
        onClick={onReset}
        className="mt-auto w-full rounded-full bg-primary text-primary-foreground py-4 text-base font-medium"
      >
        Start over
      </button>
    </main>
  );
}

function ModeSwitch({
  current,
  onPick,
}: {
  current: RouteLabel | null;
  onPick: (mode: "quick" | "standard" | "plan" | "compare") => void;
}) {
  const [open, setOpen] = useState(false);
  const options = [
    ["quick", "Quick"],
    ["standard", "Standard"],
    ["plan", "Plan"],
    ["compare", "Compare"],
  ] as const;
  return (
    <div className="mb-4">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="text-xs font-light underline underline-offset-4"
        style={{ color: "#8a8378" }}
      >
        Not the right mode?
      </button>
      {open ? (
        <div className="mt-3 grid grid-cols-2 gap-2">
          {options.map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setOpen(false);
                onPick(id);
              }}
              className={cn(
                "rounded-full border border-border px-3 py-2 text-sm font-medium",
                current === id
                  ? "bg-primary text-white border-primary"
                  : "bg-white text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/* ---------------- Entry ---------------- */

function EntryScreen({
  item,
  setItem,
  onStart,
  onChip,
  error,
  submitting,
  notice,
  price,
  onPrice,
}: {
  item: string;
  setItem: (s: string) => void;
  onStart: (text?: string) => void;
  onChip: (text: string) => void;
  error: string | null;
  submitting: boolean;
  notice?: string | null;
  price?: string;
  onPrice?: (value: string) => void;
}) {
  const [focused, setFocused] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [placeholderIndex, setPlaceholderIndex] = useState(0);
  const [examples, setExamples] = useState<readonly TrendingExample[]>(TRENDING_EXAMPLES);
  const [chips, setChips] = useState<TrendingExample[]>(() => initialTrendingChips());
  const placeholderTexts = examples.map((example) => example.text);
  const rotate = !reduceMotion && !focused && !item.trim();

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduceMotion(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadTrendingExamples().then((remote) => {
      if (cancelled || !remote) return;
      const current = new Set(TRENDING_EXAMPLES.map((example) => example.text));
      const next = new Set(remote.map((example) => example.text));
      const same = current.size === next.size && [...current].every((text) => next.has(text));
      setExamples(remote);
      if (!same) setChips(pickTrendingChips(remote));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!rotate) return;
    const id = window.setInterval(() => {
      setPlaceholderIndex((current) => (current + 1) % placeholderTexts.length);
    }, 3000);
    return () => window.clearInterval(id);
  }, [rotate, placeholderTexts.length]);

  const placeholder = reduceMotion
    ? placeholderTexts[0]
    : (placeholderTexts[placeholderIndex] ?? placeholderTexts[0]);

  return (
    <main className="flex-1 flex flex-col justify-center fade-up">
      <p className="text-[11px] tracking-label text-foreground mb-4">Take a PAUSA</p>
      <h1 className="text-4xl leading-tight mb-10 font-semibold">
        What do you need help deciding?
      </h1>
      {notice ? <p className="mb-6 text-sm font-light leading-relaxed text-foreground">{notice}</p> : null}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          onStart();
        }}
        className="space-y-4"
      >
        <div>
          <input
            autoFocus
            value={item}
            maxLength={400}
            onChange={(e) => setItem(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder={placeholder}
            aria-invalid={!!error}
            className={cn(
              "w-full rounded-[16px] bg-white border px-5 py-4 text-base text-foreground placeholder:text-border outline-none focus:ring-4 transition",
              error
                ? "border-[#b45a4a] focus:border-[#b45a4a] focus:ring-[#b45a4a]/10"
                : "border-border focus:border-primary/60 focus:ring-primary/10",
            )}
          />
          {error && (
            <p className="mt-2 px-1 text-sm font-light leading-snug" style={{ color: "#b45a4a" }}>
              {error}
            </p>
          )}
        </div>
        {onPrice ? <PriceField price={price ?? ""} onPrice={onPrice} /> : null}
        {chips.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {chips.map((example) => (
              <button
                key={example.text}
                type="button"
                disabled={submitting}
                onClick={() => {
                  onChip(example.text);
                  onStart(example.text);
                }}
                className="min-h-10 max-w-full rounded-full border border-border bg-white px-4 py-2 text-left text-sm font-light text-foreground active:scale-[0.99] disabled:opacity-40"
              >
                {example.text}
              </button>
            ))}
          </div>
        ) : null}
        <p className="text-xs font-light pt-1 px-1 text-foreground">
          Purchases and spending. A few quick taps.
        </p>

        <button
          type="submit"
          disabled={!item.trim() || submitting}
          className="mt-4 w-full rounded-full bg-primary text-primary-foreground py-4 text-base font-medium hover:bg-primary/90 active:scale-[0.99] transition disabled:opacity-40 disabled:active:scale-100 flex items-center justify-center gap-2"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Checking…
            </>
          ) : (
            "Help me decide"
          )}
        </button>
      </form>
    </main>
  );
}

/* ---------------- Preparing ---------------- */

function PreparingScreen({ item, deep = false }: { item: string; deep?: boolean }) {
  return (
    <main className="flex-1 flex flex-col items-center justify-center text-center fade-up">
      <div className="relative h-16 w-16 mb-6">
        <span className="absolute inset-0 rounded-full bg-primary/15 animate-ping" />
        <span className="absolute inset-2 rounded-full bg-primary/30" />
        <span className="absolute inset-5 rounded-full bg-primary" />
      </div>
      <p className="text-foreground/80 flex items-center gap-2 font-light">
        {deep ? (
          <Telescope className="h-4 w-4 text-primary" />
        ) : (
          <Sparkles className="h-4 w-4 text-primary" />
        )}
        {deep ? `Going deeper on ${item}…` : `Tailoring questions for ${item}…`}
      </p>
    </main>
  );
}

function formatDollars(raw: string): string {
  const amount = Number(raw);
  if (!Number.isFinite(amount)) return raw;
  return amount.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function PriceField({ price, onPrice }: { price: string; onPrice: (value: string) => void }) {
  const known = price.trim() !== "" && Number(price) > 0;
  const [editing, setEditing] = useState(!known);
  if (!known || editing) {
    return (
      <div className="relative mb-4">
        <span className="absolute left-5 top-1/2 -translate-y-1/2 text-border">$</span>
        <input
          inputMode="decimal"
          value={price}
          maxLength={12}
          onChange={(e) => onPrice(e.target.value.replace(/[^0-9.]/g, ""))}
          placeholder="Price (optional)"
          aria-label="Price"
          className="w-full rounded-[16px] bg-white border border-border pl-9 pr-5 py-4 text-base text-foreground placeholder:text-border outline-none focus:border-primary/60 focus:ring-4 focus:ring-primary/10 transition"
        />
      </div>
    );
  }
  return (
    <p className="mb-4 text-sm font-light text-foreground">
      Price: ${formatDollars(price)}
      <span className="text-border"> · </span>
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="inline-flex min-h-10 items-center underline underline-offset-4"
      >
        Edit
      </button>
    </p>
  );
}

function GotItLine({
  line,
  item,
  onEdit,
}: {
  line: string;
  item: string;
  onEdit: (next: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item);
  if (editing) {
    return (
      <form
        className="mb-4 space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          const next = draft.trim();
          if (next) onEdit(next);
          setEditing(false);
        }}
      >
        <input
          value={draft}
          maxLength={200}
          onChange={(event) => setDraft(event.target.value)}
          aria-label="What is it?"
          className="w-full rounded-[16px] bg-white border border-border px-5 py-4 text-base text-foreground outline-none focus:border-primary/60 focus:ring-4 focus:ring-primary/10"
        />
        <button
          type="submit"
          className="min-h-10 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground"
        >
          Update questions
        </button>
      </form>
    );
  }
  return (
    <p className="mb-4 text-sm font-light leading-relaxed text-foreground">
      Got it: {line}
      <span className="text-border"> · </span>
      <button
        type="button"
        onClick={() => {
          setDraft(item);
          setEditing(true);
        }}
        className="inline-flex min-h-10 items-center underline underline-offset-4"
      >
        Edit
      </button>
    </p>
  );
}

function InterpretScreen({
  item,
  ambiguity,
  onChoose,
  onBack,
}: {
  item: string;
  ambiguity: Ambiguity;
  onChoose: (choice: ReadingChoice) => void;
  onBack: () => void;
}) {
  return (
    <main className="flex-1 flex flex-col fade-up">
      <div className="flex items-center mb-10">
        <button
          onClick={onBack}
          className="h-9 w-9 rounded-full bg-white border border-border flex items-center justify-center text-muted-foreground hover:text-foreground"
          aria-label="Back"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
      </div>
      <p className="text-[11px] tracking-label text-muted-foreground mb-4">One quick check</p>
      <h2 className="text-3xl leading-snug mb-3 font-regular text-foreground">
        {ambiguity.question}
      </h2>
      <p className="text-base font-light text-muted-foreground mb-10">{item}</p>
      <div className="space-y-3 mt-auto">
        {ambiguity.choices.map((choice) => (
          <button
            key={choice.id}
            type="button"
            onClick={() => onChoose(choice)}
            className="w-full min-h-12 rounded-[16px] bg-white border border-border px-5 py-[18px] text-center text-base font-medium text-foreground active:scale-[0.99] transition"
          >
            {choice.label}
          </button>
        ))}
      </div>
    </main>
  );
}

function WasThisRight({ onSend }: { onSend: (right: boolean, text: string | null) => void }) {
  const [choice, setChoice] = useState<"up" | "down" | null>(null);
  const [text, setText] = useState("");
  const [noted, setNoted] = useState(false);
  if (noted) {
    return <p className="mb-6 text-sm font-light text-foreground">Thanks, that helps.</p>;
  }
  return (
    <div className="mb-6">
      <p className="text-sm font-light text-foreground mb-3">Was this right?</p>
      <div className="flex gap-2">
        <button
          type="button"
          aria-label="Yes, this was right"
          onClick={() => {
            setChoice("up");
            setNoted(true);
            onSend(true, null);
          }}
          className={cn(
            "inline-flex min-h-10 items-center gap-2 rounded-full border border-border bg-white px-4 text-sm",
            choice === "up" && "border-primary",
          )}
        >
          <ThumbsUp className="h-4 w-4" />
          Yes
        </button>
        <button
          type="button"
          aria-label="No, this was wrong"
          onClick={() => {
            setChoice("down");
            onSend(false, null);
          }}
          className={cn(
            "inline-flex min-h-10 items-center gap-2 rounded-full border border-border bg-white px-4 text-sm",
            choice === "down" && "border-primary",
          )}
        >
          <ThumbsDown className="h-4 w-4" />
          No
        </button>
      </div>
      {choice === "down" ? (
        <form
          className="mt-3 space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            setNoted(true);
            onSend(false, text.trim() || null);
          }}
        >
          <textarea
            value={text}
            maxLength={300}
            rows={3}
            onChange={(event) => setText(event.target.value)}
            placeholder="What did we get wrong?"
            aria-label="What did we get wrong?"
            className="w-full rounded-[16px] bg-white border border-border px-4 py-3 text-sm font-light text-foreground outline-none focus:border-primary/60"
          />
          <p className="text-xs font-light text-muted-foreground">{text.length}/300</p>
          <button
            type="submit"
            className="min-h-10 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground"
          >
            Send
          </button>
        </form>
      ) : null}
    </div>
  );
}

/* ---------------- Questions ---------------- */

const answerStyles: Record<number, string> = {
  0: "bg-primary text-white", // Yes
  1: "bg-wait text-foreground", // Maybe
  2: "bg-skip text-foreground", // No
};

function QuestionScreen({
  index,
  total,
  prompt,
  onAnswer,
  choices,
  onBack,
  deep = false,
  price,
  onPrice,
  interpretation,
  itemNoun,
  onEditInterpretation,
  modeSwitch,
}: {
  index: number;
  total: number;
  prompt: string;
  onAnswer: (c: Choice, label?: string) => void;
  choices?: { label: string; score: Choice }[];
  onBack: () => void;
  deep?: boolean;
  price?: string;
  onPrice?: (value: string) => void;
  interpretation?: string | null;
  itemNoun?: string;
  onEditInterpretation?: (next: string) => void;
  modeSwitch?: React.ReactNode;
}) {
  return (
    <main className="flex-1 flex flex-col fade-up" key={`${deep ? "d" : "q"}-${index}`}>
      <div className="flex items-center gap-3 mb-12">
        <button
          onClick={onBack}
          className="h-9 w-9 rounded-full bg-white border border-border flex items-center justify-center text-muted-foreground hover:text-foreground"
          aria-label="Back"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="flex-1 flex items-center justify-center gap-2">
          {Array.from({ length: total }).map((_, i) => (
            <span
              key={i}
              className={cn(
                "h-2 w-2 rounded-full transition-colors",
                i <= index ? "bg-primary" : "bg-border",
              )}
            />
          ))}
        </div>
        <div className="h-9 w-9" />
      </div>

      <div className="flex-1 flex flex-col">
        <p className="text-[11px] tracking-label text-muted-foreground mb-4 flex items-center gap-1.5">
          {deep ? <Telescope className="h-3 w-3" /> : null}
          {deep ? "Deep" : "Question"} {index + 1} of {total}
        </p>

        <h2 className="text-3xl leading-snug mb-8 font-regular text-foreground">{prompt}</h2>
        {interpretation && onEditInterpretation ? (
          <GotItLine line={interpretation} item={itemNoun ?? ""} onEdit={onEditInterpretation} />
        ) : null}
        {onPrice ? <PriceField price={price ?? ""} onPrice={onPrice} /> : null}
        {modeSwitch}

        <div className="space-y-3 mt-auto">
          {(choices ?? ANSWER_OPTIONS.map((label, score) => ({ label, score: score as Choice }))).map(
            (option, i) => (
              <button
                key={option.label}
                onClick={() => onAnswer(option.score, option.label)}
                className={cn(
                  "w-full rounded-[16px] px-5 py-[18px] text-center text-base font-medium active:scale-[0.99] transition",
                  answerStyles[Math.min(i, 2)],
                )}
              >
                {option.label}
              </button>
            ),
          )}
        </div>
      </div>
    </main>
  );
}

/* ---------------- Loading ---------------- */

function PausedScreen({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <main className="flex-1 flex flex-col justify-center fade-up">
      <p className="text-base font-light leading-relaxed mb-3" style={{ color: "#b45a4a" }}>
        {message}
      </p>
      <p className="text-sm font-light text-foreground/80 mb-8">Your answers are still here.</p>
      <button
        type="button"
        onClick={onRetry}
        className="w-full rounded-full bg-primary text-primary-foreground py-4 text-base font-medium hover:bg-primary/90 active:scale-[0.99] transition"
      >
        Try again
      </button>
    </main>
  );
}

function LoadingScreen({ deep = false }: { deep?: boolean }) {
  return (
    <main className="flex-1 flex flex-col items-center justify-center text-center fade-up">
      <div className="relative h-16 w-16 mb-6">
        <span className="absolute inset-0 rounded-full bg-primary/15 animate-ping" />
        <span className="absolute inset-2 rounded-full bg-primary/30" />
        <span className="absolute inset-5 rounded-full bg-primary" />
      </div>
      <p className="text-muted-foreground flex items-center gap-2 font-light">
        <Loader2 className="h-4 w-4 animate-spin" />
        {deep ? "Reflecting deeper…" : "Taking a breath…"}
      </p>
    </main>
  );
}

/* ---------------- Result ---------------- */

const decisionMeta: Record<
  Decision,
  { label: string; bg: string; text: string; cta: string; strike?: boolean }
> = {
  BUY: {
    label: "BUY",
    bg: "bg-buy",
    text: "text-white",
    cta: "Proceed gently",
  },
  WAIT: {
    label: "WAIT",
    bg: "bg-wait",
    text: "text-foreground",
    cta: "Remind me tomorrow",
  },
  SKIP: {
    label: "SKIP",
    bg: "bg-skip",
    text: "text-foreground",
    cta: "Save this decision",
    strike: true,
  },
};

function ResultScreen({
  item,
  price,
  decision,
  explanation,
  estUses,
  deep,
  onReset,
  onHistory,
  onInvest,
  onDeeper,
  notice,
  onFeedback,
}: {
  item: string;
  price?: number;
  decision: Decision;
  explanation: string;
  estUses: number;
  deep: boolean;
  onReset: () => void;
  onHistory: () => void;
  onInvest: () => void;
  onDeeper?: () => void;
  notice?: string | null;
  onFeedback?: (right: boolean, text: string | null) => void;
}) {
  const meta = decisionMeta[decision];
  const cpu = price && estUses ? price / estUses : null;
  const ctaStyle =
    decision === "BUY"
      ? "bg-primary text-white"
      : decision === "WAIT"
        ? "bg-wait text-foreground"
        : "bg-foreground text-white";

  return (
    <main className="flex-1 flex flex-col fade-up">
      <p className="text-[11px] tracking-label text-muted-foreground mb-3 flex items-center gap-2">
        Your pausa
        {deep && (
          <span className="inline-flex items-center gap-1 text-primary normal-case tracking-normal font-light">
            <Telescope className="h-3 w-3" /> deep
          </span>
        )}
      </p>
      <h2 className="text-xl text-foreground/80 mb-8 truncate font-regular">{item}</h2>

      <div className={cn("rounded-[24px] p-8 mb-6", meta.bg, meta.text)}>
        <div className="flex items-baseline justify-between mb-5">
          <span
            className={cn(
              "font-display text-6xl font-semibold tracking-tight",
              meta.strike && "line-through decoration-2 decoration-foreground/40",
            )}
          >
            {meta.label}
          </span>
          {price ? (
            <span className="text-sm font-light opacity-80">${price.toFixed(2)}</span>
          ) : null}
        </div>
        <p className="text-base leading-relaxed font-regular whitespace-pre-line opacity-95">
          {explanation}
        </p>

        {cpu !== null && (
          <p className="mt-6 text-xs font-light opacity-75">
            Est. cost per use: <span className="font-medium">${cpu.toFixed(2)}</span>
            <span className="opacity-70"> · based on {estUses} uses</span>
          </p>
        )}
      </div>

      {notice ? (
        <p className="mb-4 text-sm font-light leading-snug" style={{ color: "#b45a4a" }}>
          {notice}
        </p>
      ) : null}

      {onFeedback ? <WasThisRight onSend={onFeedback} /> : null}

      <div className="mt-auto space-y-3">
        <button
          onClick={onHistory}
          className={cn(
            "w-full rounded-full py-4 text-base font-medium active:scale-[0.99] transition",
            ctaStyle,
          )}
        >
          {meta.cta}
        </button>
        {onDeeper && (
          <button
            type="button"
            onClick={onDeeper}
            className="w-full rounded-full bg-white border-2 py-4 text-base font-medium active:scale-[0.99] transition"
            style={{ borderColor: "#55614b", color: "#55614b" }}
          >
            Go deeper
          </button>
        )}
        {price && decision !== "BUY" && (
          <button
            onClick={onInvest}
            className="w-full rounded-full bg-white border-2 py-4 text-base font-medium active:scale-[0.99] transition"
            style={{ borderColor: "#55614b", color: "#55614b" }}
          >
            Put it to work?
          </button>
        )}
        <button
          onClick={onReset}
          className="w-full rounded-full bg-transparent border border-border py-4 text-base font-light text-foreground hover:bg-white/50 transition"
        >
          Decide on something else
        </button>
      </div>
    </main>
  );
}

/* ---------------- Invest ---------------- */

function formatMoney(n: number): string {
  return "$" + Math.round(n).toLocaleString("en-US");
}

function InvestScreen({
  item,
  price,
  onBack,
}: {
  item: string;
  price: number;
  onBack: () => void;
}) {
  const y5 = price * Math.pow(1.1, 5);
  const y10 = price * Math.pow(1.1, 10);
  const y20 = price * Math.pow(1.1, 20);

  return (
    <main className="flex-1 flex flex-col fade-up">
      <div className="flex items-center mb-10">
        <button
          onClick={onBack}
          className="h-9 w-9 rounded-full bg-white border border-border flex items-center justify-center"
          aria-label="Back"
          style={{ color: "#44413c" }}
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
      </div>

      <p className="text-[11px] tracking-label mb-3" style={{ color: "#d8cfc4" }}>
        What if you invested it
      </p>
      <h2 className="text-2xl font-semibold mb-2" style={{ color: "#44413c" }}>
        {item} · ${price.toFixed(2)}
      </h2>

      <h1 className="text-3xl leading-tight font-semibold mt-8 mb-6" style={{ color: "#44413c" }}>
        Your {item} could become {formatMoney(y20)}
      </h1>

      <div
        className="rounded-[16px] p-7 text-white space-y-7"
        style={{ backgroundColor: "#55614b" }}
      >
        <div>
          <p className="text-lg font-semibold">📈 S&P 500 Index Fund</p>
          <p className="text-sm font-light opacity-80 mt-1">Historical avg. 10% annual return</p>
        </div>

        <div>
          <p className="text-3xl font-semibold">{formatMoney(y5)}</p>
          <p className="text-sm font-light opacity-80 mt-1">in 5 years</p>
        </div>
        <div>
          <p className="text-4xl font-semibold">{formatMoney(y10)}</p>
          <p className="text-sm font-light opacity-80 mt-1">in 10 years</p>
        </div>
        <div>
          <p className="text-6xl font-semibold tracking-tight">{formatMoney(y20)}</p>
          <p className="text-sm font-light opacity-80 mt-2">in 20 years</p>
        </div>
      </div>

      <div className="mt-auto pt-10 space-y-5">
        <a
          href="https://www.acorns.com"
          target="_blank"
          rel="noopener noreferrer"
          className="block w-full rounded-full py-4 text-base font-medium text-white text-center active:scale-[0.99] transition"
          style={{ backgroundColor: "#55614b" }}
        >
          Start investing
        </a>
        <p className="text-xs font-light text-center" style={{ color: "#d8cfc4" }}>
          Projections are estimates only. Past performance does not guarantee future results. This
          is not financial advice.
        </p>
      </div>
    </main>
  );
}

/* ---------------- Essential Check ---------------- */

function EssentialCheckScreen({
  item,
  onYes,
  onUpgrade,
  onUnsure,
  onBack,
}: {
  item: string;
  onYes: () => void;
  onUpgrade: () => void;
  onUnsure: () => void;
  onBack: () => void;
}) {
  return (
    <main className="flex-1 flex flex-col fade-up">
      <div className="flex items-center mb-10">
        <button
          onClick={onBack}
          className="h-9 w-9 rounded-full bg-white border border-border flex items-center justify-center"
          aria-label="Back"
          style={{ color: "#44413c" }}
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
      </div>

      <p className="text-[11px] tracking-label text-muted-foreground mb-4">Quick check</p>
      <h2 className="text-3xl leading-snug mb-2 font-semibold text-foreground">
        Is this something you&rsquo;re out of or truly need right now?
      </h2>
      <p className="text-base font-light text-muted-foreground mb-12 truncate">{item}</p>

      <div className="space-y-3 mt-auto">
        <button
          onClick={onYes}
          className="w-full rounded-[16px] bg-primary text-white px-5 py-[18px] text-center text-base font-medium active:scale-[0.99] transition"
        >
          Yes, I need it
        </button>
        <button
          onClick={onUpgrade}
          className="w-full rounded-[16px] bg-wait text-foreground px-5 py-[18px] text-center text-base font-medium active:scale-[0.99] transition"
        >
          No, it&rsquo;s an upgrade
        </button>
        <button
          onClick={onUnsure}
          className="w-full rounded-[16px] bg-skip text-foreground px-5 py-[18px] text-center text-base font-medium active:scale-[0.99] transition"
        >
          Not sure
        </button>
      </div>
    </main>
  );
}

/* ---------------- Essential Result (fast-lane BUY) ---------------- */

function EssentialResultScreen({
  item,
  price,
  onMarkNeeded,
  onPausa,
  onReset,
  onFeedback,
}: {
  item: string;
  price?: number;
  onMarkNeeded: () => void;
  onPausa: () => void;
  onReset: () => void;
  onFeedback?: (right: boolean, text: string | null) => void;
}) {
  return (
    <main className="flex-1 flex flex-col fade-up">
      <p className="text-[11px] tracking-label text-muted-foreground mb-3">Your pausa</p>
      <h2 className="text-xl text-foreground/80 mb-8 truncate font-regular">{item}</h2>

      <div className="rounded-[24px] p-8 mb-6 bg-buy text-white">
        <div className="flex items-baseline justify-between mb-5">
          <span className="font-display text-6xl font-semibold tracking-tight">BUY</span>
          {price ? (
            <span className="text-sm font-light opacity-80">${price.toFixed(2)}</span>
          ) : null}
        </div>
        <p className="text-base leading-relaxed font-regular whitespace-pre-line opacity-95">
          This looks like a routine essential. If you&rsquo;re out or running low, it&rsquo;s
          reasonable to buy. Keep it practical and avoid upgrading just because it&rsquo;s on sale.
        </p>
      </div>

      {onFeedback ? <WasThisRight onSend={onFeedback} /> : null}

      <div className="mt-auto space-y-3">
        <button
          onClick={onMarkNeeded}
          className="w-full rounded-full bg-primary text-white py-4 text-base font-medium active:scale-[0.99] transition"
        >
          Mark as needed
        </button>
        <button
          onClick={onPausa}
          className="w-full rounded-full bg-white border-2 py-4 text-base font-medium active:scale-[0.99] transition"
          style={{ borderColor: "#55614b", color: "#55614b" }}
        >
          I&rsquo;m unsure &mdash; Pausa it
        </button>
        <button
          onClick={onReset}
          className="w-full rounded-full bg-transparent border border-border py-4 text-base font-light text-foreground hover:bg-white/50 transition"
        >
          Decide on something else
        </button>
      </div>
    </main>
  );
}
