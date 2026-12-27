import React from 'react';
import { ArrowRight, ShieldCheck, Terminal, UtensilsCrossed } from 'lucide-react';

interface LandingPageProps {
  onGoogleSignIn: () => void;
  onDemoEvalSession: () => void;
  onExploreGuest: () => void;
  authLoading?: boolean;
  authError?: string | null;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onGoogleSignIn,
  onDemoEvalSession,
  onExploreGuest,
  authLoading,
  authError,
}) => {
  return (
    <div className="min-h-screen bg-[#0B0E11] text-[#E8EDF2] flex flex-col">
      {/* Strict 3-zone top bar contract */}
      <header className="w-full max-w-6xl mx-auto flex items-center justify-between gap-8 px-6 py-5 border-b border-[#192028]">
        <a
          href="#top"
          className="text-lg font-bold tracking-tight text-[#E8EDF2] whitespace-nowrap shrink-0"
        >
          Twiggy Genie
        </a>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#9AA7B4]">
          <a href="#features" className="hover:text-[#E8EDF2] transition-colors whitespace-nowrap shrink-0">
            Guardrails
          </a>
          <a href="#mcp" className="hover:text-[#E8EDF2] transition-colors whitespace-nowrap shrink-0">
            MCP Server
          </a>
          <button
            onClick={onExploreGuest}
            className="hover:text-[#E8EDF2] transition-colors whitespace-nowrap shrink-0"
          >
            Restaurants
          </button>
        </nav>

        <div className="shrink-0">
          <button
            onClick={onGoogleSignIn}
            disabled={authLoading}
            className="px-4 py-2 text-xs font-semibold text-[#0B0E11] bg-[#10B981] hover:bg-[#34D399] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {authLoading ? 'Signing in…' : 'Sign in with Google'}
          </button>
        </div>
      </header>

      {/* Hero split */}
      <main id="top" className="flex-1 w-full max-w-6xl mx-auto px-6 py-14 lg:py-20 space-y-20">
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
            <h1 className="text-4xl lg:text-5xl font-bold leading-[1.1] text-[#E8EDF2] text-balance">
              Safe AI food ordering across chat and MCP.
            </h1>
            <p className="text-base text-[#9AA7B4] leading-relaxed max-w-xl">
              Order from 120 restaurants and 3,000 dishes across 6 Indian cities using Genie or any
              remote MCP assistant. Dietary rules, allergens, budgets, and single-use confirmation
              IDs are enforced in PostgreSQL before every order.
            </p>

            {authError && (
              <div className="rounded-lg border border-[#5B252A] bg-[#241315] px-4 py-3 text-xs text-[#FCA5A5]">
                {authError}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                onClick={onGoogleSignIn}
                disabled={authLoading}
                className="px-6 py-3 text-sm font-semibold text-[#0B0E11] bg-[#10B981] hover:bg-[#34D399] disabled:opacity-60 rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap"
              >
                Continue with Google
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                onClick={onDemoEvalSession}
                disabled={authLoading}
                className="px-5 py-3 text-sm font-medium text-[#E8EDF2] border border-[#2A3440] hover:bg-[#141920] disabled:opacity-60 rounded-xl transition-colors whitespace-nowrap"
              >
                Start Isolated Demo Session
              </button>
            </div>
            <p className="text-xs text-[#7F8C99]">
              Demo sessions call <span className="font-mono text-[#9AA7B4]">POST /api/eval/token</span>{' '}
              and run against real Cloud SQL PostgreSQL and <span className="font-mono text-[#9AA7B4]">/mcp</span>.
            </p>
          </div>

          <div className="lg:col-span-6 rounded-2xl overflow-hidden border border-[#1F262E] bg-[#11161C] min-h-[320px] lg:min-h-[400px]">
            <img
              src="/src/assets/images/hero_culinary_table_1798218543112.jpg"
              alt="Contemporary Indian dining spread with saffron biryani and masala dosa"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          </div>
        </section>

        {/* Grounded factual strip */}
        <section className="grid grid-cols-2 md:grid-cols-4 gap-6 border-y border-[#192028] py-8">
          <div>
            <p className="font-mono text-2xl font-semibold text-[#E8EDF2] tabular-nums">120</p>
            <p className="text-xs text-[#8B98A5] mt-1">Restaurants across 6 cities</p>
          </div>
          <div>
            <p className="font-mono text-2xl font-semibold text-[#E8EDF2] tabular-nums">3,000</p>
            <p className="text-xs text-[#8B98A5] mt-1">Indexed dishes with allergen tags</p>
          </div>
          <div>
            <p className="font-mono text-2xl font-semibold text-[#10B981] tabular-nums">8</p>
            <p className="text-xs text-[#8B98A5] mt-1">Remote Streamable HTTP MCP tools</p>
          </div>
          <div>
            <p className="font-mono text-2xl font-semibold text-[#E8EDF2] tabular-nums">5 min</p>
            <p className="text-xs text-[#8B98A5] mt-1">Single-use order confirmation TTL</p>
          </div>
        </section>

        {/* Feature Trio */}
        <section id="features" className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-6 space-y-3">
            <ShieldCheck className="h-5 w-5 text-[#10B981]" />
            <h2 className="text-base font-semibold text-[#E8EDF2]">Backend Guardrails</h2>
            <p className="text-sm text-[#8B98A5] leading-relaxed">
              Vegetarian, Jain-verified, eggetarian, allergen normalization, closed-store checks,
              and prompt-injection boundaries are enforced deterministically in server code.
            </p>
          </div>

          <div id="mcp" className="rounded-xl border border-[#1F262E] bg-[#11161C] p-6 space-y-3">
            <Terminal className="h-5 w-5 text-[#14B8A6]" />
            <h2 className="text-base font-semibold text-[#E8EDF2]">Unified MCP Engine</h2>
            <p className="text-sm text-[#8B98A5] leading-relaxed">
              Genie acts as a true MCP client calling <span className="font-mono text-xs">/mcp</span>{' '}
              over Streamable HTTP with Bearer tokens—the exact same 8 tools external assistants use.
            </p>
          </div>

          <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-6 space-y-3">
            <UtensilsCrossed className="h-5 w-5 text-[#10B981]" />
            <h2 className="text-base font-semibold text-[#E8EDF2]">Transactional Checkout</h2>
            <p className="text-sm text-[#8B98A5] leading-relaxed">
              Every order separates preview from placement with cart-snapshot hashes, flat ₹35
              delivery + 5% GST breakdowns, extra ₹2,000+ approval, and persisted lifecycle tracking.
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#192028] py-6 px-6 text-center text-xs text-[#6B7785]">
        Twiggy Genie · Powered by Cloud SQL PostgreSQL, Gemini, and the Model Context Protocol
      </footer>
    </div>
  );
};
