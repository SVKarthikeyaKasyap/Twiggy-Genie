import React, { useEffect, useRef, useState } from 'react';
import { Send, ArrowRight, RotateCcw } from 'lucide-react';
import type { ChatMessage, OrderData, OrderPreviewData, UserProfileData } from '../types.ts';
import { ToolCallTrace } from './ToolCallTrace.tsx';
import { MarkdownMessage } from './MarkdownMessage.tsx';

interface ChatWorkspaceProps {
  user: UserProfileData;
  messages: ChatMessage[];
  streaming: boolean;
  onSendMessage: (text: string) => void;
  onResetChat: () => void;
  onOpenPreview: (preview: OrderPreviewData) => void;
  onTrackOrder: (order: OrderData) => void;
}

const STARTER_PROMPTS = [
  'Find spicy vegetarian food under ₹300, no peanuts, delivery within 30 minutes.',
  'Show me Jain-friendly lunch options in my city.',
  'I want South Indian breakfast under ₹350.',
  'Track my most recent order.',
];

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  user,
  messages,
  streaming,
  onSendMessage,
  onResetChat,
  onOpenPreview,
  onTrackOrder,
}) => {
  const [input, setInput] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || streaming) return;
    setInput('');
    onSendMessage(trimmed);
  };

  return (
    <div className="flex h-full flex-col">
      {/* Subtle chat toolbar */}
      <div className="flex items-center justify-between px-6 py-3 border-b border-[#1F262E] bg-[#0B0E11]">
        <div>
          <h1 className="text-sm font-semibold text-[#E8EDF2]">Genie Assistant</h1>
          <p className="text-xs text-[#7F8C99]">
            {user.profile.diet} · {user.profile.city} · Budget ₹{user.profile.budgetRupees}
            {user.profile.allergens.length > 0
              ? ` · Avoiding ${user.profile.allergens.join(', ')}`
              : ''}
          </p>
        </div>
        {messages.length > 0 && (
          <button
            onClick={onResetChat}
            disabled={streaming}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-[#9AA7B4] hover:text-[#E8EDF2] border border-[#232B34] rounded-lg transition-colors whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            New Chat
          </button>
        )}
      </div>

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto px-6 py-6">
        {messages.length === 0 ? (
          <div className="max-w-2xl mx-auto py-12 space-y-8">
            <div className="space-y-2">
              <h2 className="text-2xl font-semibold text-[#E8EDF2] text-balance">
                What would you like to order today?
              </h2>
              <p className="text-sm text-[#8B98A5] leading-relaxed">
                Genie queries the live restaurant catalog over the remote MCP server, verifies your
                dietary and allergen guardrails on every cart update, and always asks for explicit
                confirmation before placing an order.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  onClick={() => onSendMessage(prompt)}
                  disabled={streaming}
                  className="text-left p-4 rounded-xl border border-[#1F262E] bg-[#11161C] hover:border-[#2E3B49] hover:bg-[#141A22] transition-colors flex flex-col justify-between gap-3"
                >
                  <span className="text-xs text-[#D0DAE3] leading-relaxed">{prompt}</span>
                  <span className="text-[11px] font-medium text-[#10B981] inline-flex items-center gap-1">
                    Send prompt <ArrowRight className="h-3 w-3" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto space-y-6">
            {messages.map((msg, idx) => {
              const isLast = idx === messages.length - 1;
              const isErrorMsg = msg.role === 'assistant' && msg.content.startsWith('Error:');
              return (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] ${
                    msg.role === 'user'
                      ? 'rounded-2xl rounded-br-sm bg-[#16231F] border border-[#1E3B31] px-4 py-3 text-sm text-[#E8EDF2]'
                      : 'w-full rounded-xl border border-[#1F262E] bg-[#11161C] px-4 py-4 text-sm text-[#DCE4EC]'
                  }`}
                >
                  {msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0 && (
                    <ToolCallTrace traces={msg.toolCalls} />
                  )}

                  {msg.role === 'assistant' ? (
                    msg.content ? (
                      <MarkdownMessage content={msg.content} isError={isErrorMsg} />
                    ) : streaming && isLast ? (
                      <p className="text-sm text-[#8B98A5] animate-pulse">Thinking…</p>
                    ) : null
                  ) : (
                    <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>
                  )}

                  {msg.preview && msg.preview.ok && (
                    <div className="mt-4 pt-3 border-t border-[#1F262E] flex items-center justify-between gap-3">
                      <span className="text-xs text-[#9AA7B4]">
                        Preview ready ({msg.preview.summary?.totalFormatted})
                      </span>
                      <button
                        onClick={() => onOpenPreview(msg.preview!)}
                        className="px-3.5 py-1.5 text-xs font-semibold text-[#0B0E11] bg-[#10B981] hover:bg-[#34D399] rounded-lg transition-colors whitespace-nowrap"
                      >
                        Review & Confirm
                      </button>
                    </div>
                  )}

                  {msg.order && (
                    <div className="mt-4 pt-3 border-t border-[#1F262E] flex items-center justify-between gap-3">
                      <span className="text-xs text-[#34D399] font-medium">
                        Order {msg.order.id} placed ({msg.order.totalFormatted})
                      </span>
                      <button
                        onClick={() => onTrackOrder(msg.order!)}
                        className="px-3.5 py-1.5 text-xs font-medium text-[#E8EDF2] border border-[#2C3743] hover:bg-[#192028] rounded-lg transition-colors whitespace-nowrap"
                      >
                        Track Live
                      </button>
                    </div>
                  )}
                </div>
              </div>
              );
            })}
            <div ref={endRef} />
          </div>
        )}
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="border-t border-[#1F262E] bg-[#0B0E11] px-6 py-4"
      >
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={streaming}
            placeholder={
              streaming
                ? 'Genie is executing MCP tools…'
                : 'Ask Genie for dishes, swap items, preview, or track an order…'
            }
            className="flex-1 h-11 px-4 rounded-xl bg-[#12161B] border border-[#252E38] text-sm text-[#E8EDF2] placeholder:text-[#667380] focus:outline-none focus:border-[#10B981] transition-colors"
          />
          <button
            type="submit"
            disabled={streaming || !input.trim()}
            aria-label="Send message"
            className="h-11 px-4 flex items-center gap-2 rounded-xl text-sm font-semibold text-[#0B0E11] bg-[#10B981] hover:bg-[#34D399] disabled:bg-[#232B34] disabled:text-[#6B7785] transition-colors shrink-0"
          >
            <Send className="h-4 w-4" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </div>
      </form>
    </div>
  );
};
