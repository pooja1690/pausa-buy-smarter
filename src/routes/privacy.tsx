import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef } from "react";
import { ArrowLeft } from "lucide-react";
import { analyticsSource } from "@/lib/analytics";
import { trackAnalytics } from "@/lib/analytics.functions";

// No public email is listed on the site or in this repo.
// Swap this for a mailto: link when one should be published.
const CONTACT_HREF = "https://github.com/pooja1690/pausa-buy-smarter/issues";
const CONTACT_LABEL = "the public PAUSA project";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy — PAUSA" },
      {
        name: "description",
        content: "What PAUSA does with what you type, and what it does not do.",
      },
    ],
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  const track = useServerFn(trackAnalytics);
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    void track({ data: { name: "privacy_open", source: analyticsSource() } }).catch(() => {});
  }, [track]);

  return (
    <div className="pausa-screen">
      <header className="flex items-center gap-3 pb-8">
        <Link
          to="/"
          className="h-9 w-9 rounded-full bg-white border border-border flex items-center justify-center text-muted-foreground hover:text-foreground"
          aria-label="Back"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <h1 className="text-2xl font-semibold">Privacy</h1>
      </header>

      <main className="flex-1 fade-up space-y-8 pb-10">
        <p className="text-sm font-light leading-relaxed text-foreground/90">
          A plain account of what happens when you use PAUSA.
        </p>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">What you type</h2>
          <p className="text-sm font-light leading-relaxed">
            The item, the price if you add one, and your answers are sent to this site&rsquo;s
            server. If the extension finds what a garment is made of, that material line is sent
            too. The server sends them to Anthropic, an AI company, to write the questions and a
            short explanation.
          </p>
          <p className="text-sm font-light leading-relaxed">
            Buy, Wait, or Skip is calculated in your browser from your answers. The explanation is
            written to match that result.
          </p>
          <p className="text-sm font-light leading-relaxed">
            Some everyday items, such as toothpaste or dish soap, are recognized on your device and
            are not sent to the AI.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">Your history</h2>
          <p className="text-sm font-light leading-relaxed">
            Decisions you keep are stored in this browser only. There is no account and no login.
            Clearing this site&rsquo;s data in your browser removes that history. That on-device
            history works the same as before.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">A short note we keep</h2>
          <p className="text-sm font-light leading-relaxed">
            When you get a verdict, we also keep a note so we can see what people asked and whether
            the answer was right. The note has the words you typed, the price, the questions and
            answers, the verdict, and any &ldquo;was this right?&rdquo; feedback.
          </p>
          <p className="text-sm font-light leading-relaxed">
            It also has a random ID that stays in this browser. That ID is not your name, email, or
            account. We do not keep your name, email, location, or the network address with the
            note. The note says only whether it came from the website or the extension.
          </p>
          <p className="text-sm font-light leading-relaxed">
            Notes are deleted after 30 days. They are not sold, and they are not used for ads.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">What we count</h2>
          <p className="text-sm font-light leading-relaxed">
            We count how a check moves along, not what you typed. That includes the kind of request,
            whether a price was already there, Buy, Wait, or Skip, which question you reached,
            whether you left early or started over, whether you said the verdict was right, and
            whether you opened history or this page.
          </p>
          <p className="text-sm font-light leading-relaxed">
            We do not send the words you typed, your answers, or what you wrote when something was
            wrong. Taps on the examples send only the example we wrote. Sharing a result is counted
            when that button exists. It is not in the app yet.
          </p>
          <p className="text-sm font-light leading-relaxed">
            Those counts are written to the server log. On the live site, askpausa.com, the same
            counts go to Umami, a privacy-friendly counter. A preview or your own computer does not
            send them. We do not sell data, and we do not use advertising cookies.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">Slowing down misuse</h2>
          <p className="text-sm font-light leading-relaxed">
            The AI features are limited for a short time by network address, so they cannot be
            hammered. That limit is not an account, and we do not sell it.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">Chrome extension</h2>
          <p className="text-sm font-light leading-relaxed">
            The optional extension reads the product name and price on the current tab when you
            click its icon, then can open PAUSA with those filled in. Sites you mute stay in the
            extension on your device.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">Contact</h2>
          <p className="text-sm font-light leading-relaxed">
            Questions about privacy? Write via{" "}
            <a
              href={CONTACT_HREF}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-4"
            >
              {CONTACT_LABEL}
            </a>
            . This site does not publish a separate email address.
          </p>
        </section>
      </main>
    </div>
  );
}
