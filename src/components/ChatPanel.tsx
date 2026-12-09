'use client';

import React, { useState, useRef, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useAnyModalOpen } from '@/lib/modalState';
import { MessageSquare, X, Send, Trash2, Bot, User, Sparkles, ChevronRight, CornerDownLeft, ShieldCheck } from 'lucide-react';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface ChatPanelProps {
  reviewId: string;
}

const STARTERS = [
  "What are the most critical findings?",
  "How do I fix the security vulnerabilities?",
  "Which files need the most attention?",
  "Explain the highest severity finding",
];

export default function ChatPanel({ reviewId }: ChatPanelProps) {
  const [isOpen, setIsOpen] = useState(false);
  const dialogOpen = useAnyModalOpen();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  // Lock background scrolling strictly when chatbot panel is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
    }
  }, [messages, isOpen]);

  const sendMessage = async (userMsg: string) => {
    if (!userMsg.trim() || isStreaming) return;

    const currentHistory = [...messages];
    setMessages(prev => [...prev, { role: 'user', content: userMsg }, { role: 'assistant', content: '' }]);
    setInput('');
    setIsStreaming(true);

    try {
      const res = await fetch(`/api/reviews/${reviewId}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: userMsg, history: currentHistory }),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || 'Failed to send message');
      }

      const reader = res.body?.getReader();
      const decoder = new TextDecoder();

      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = decoder.decode(value, { stream: true });
          setMessages(prev => {
            const updated = [...prev];
            if (updated.length > 0) {
              updated[updated.length - 1] = {
                ...updated[updated.length - 1],
                content: updated[updated.length - 1].content + chunk,
              };
            }
            return updated;
          });
        }
      }
    } catch (err) {
      setMessages(prev => {
        const updated = [...prev];
        if (updated.length > 0 && updated[updated.length - 1].role === 'assistant') {
          updated[updated.length - 1].content = `Error: ${(err as NodeJS.ErrnoException).message || 'Failed to get response'}`;
        }
        return updated;
      });
    } finally {
      setIsStreaming(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage(input);
    }
  };

  return (
    <>
      {/* Floating Trigger FAB with Pulsing Ring */}
      <div
        className={`fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-40 transition duration-200 ${
          dialogOpen ? 'pointer-events-none opacity-50 blur-[3px]' : ''
        }`}
        aria-hidden={dialogOpen || undefined}
      >
        <button
          onClick={() => setIsOpen(prev => !prev)}
          disabled={dialogOpen}
          tabIndex={dialogOpen ? -1 : 0}
          className={`h-14 w-14 sm:h-16 sm:w-16 rounded-full bg-indigo-600 text-white shadow-lg shadow-black/40 transition-colors hover:bg-indigo-500 flex items-center justify-center ${
            isOpen ? 'bg-zinc-800 hover:bg-zinc-700' : ''
          }`}
          aria-label={isOpen ? "Close Assistant" : "Ask Review AI Assistant"}
          title={isOpen ? 'Close Assistant' : 'Ask Review AI Assistant'}
        >
          {isOpen ? <X className="w-6 h-6 sm:w-7 sm:h-7" /> : <MessageSquare className="w-6 h-6 sm:w-7 sm:h-7" />}
        </button>
      </div>

      {/* Backdrop overlay (Locks background scroll & closes on click outside) */}
      {isOpen && (
        <div
          onClick={() => setIsOpen(false)}
          className="fixed inset-0 z-40 bg-black/60 transition-opacity animate-in fade-in duration-200"
        />
      )}

      {/* Slide-in drawer */}
      <div
        className={`fixed inset-2 sm:inset-auto sm:top-4 sm:right-4 sm:bottom-4 z-50 sm:w-[480px] sm:max-w-[calc(100vw-2rem)] bg-zinc-950 border border-zinc-800 rounded-lg shadow-2xl shadow-black/60 flex flex-col overflow-hidden transition-all duration-200 ease-out transform ${
          isOpen ? 'translate-x-0 opacity-100' : 'translate-x-full opacity-0 pointer-events-none'
        }`}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 sm:gap-3.5 min-w-0">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">Ask about this review</h3>
              <p className="text-xs text-zinc-400">Answers use the findings and retrieved source code</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {messages.length > 0 && (
              <button
                onClick={() => setMessages([])}
                className="p-2 rounded-md text-zinc-400 hover:text-rose-400 hover:bg-zinc-800/80 transition-colors"
                title="Clear chat"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={() => setIsOpen(false)}
              className="p-2 rounded-md text-zinc-400 hover:text-zinc-50 hover:bg-zinc-800/80 transition-colors"
              title="Close panel"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Message Container Area */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-5 space-y-4 sm:space-y-5 scrollbar-thin scrollbar-thumb-slate-800 scrollbar-track-transparent">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col justify-center items-center text-center px-2 space-y-6">
              <div className="space-y-1.5 max-w-xs">
                <h4 className="text-base font-semibold text-zinc-100">Ask about this repository</h4>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  Ask why something was flagged, where code lives, or how to fix an issue.
                </p>
              </div>

              {/* Starter Question Pills */}
              <div className="w-full space-y-2.5 pt-2">
                <span className="text-xs font-medium text-zinc-400 block text-left px-1">
                  Try asking
                </span>
                {STARTERS.map((starter, idx) => (
                  <button
                    key={idx}
                    onClick={() => sendMessage(starter)}
                    className="w-full p-3.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-left text-sm text-zinc-300 hover:text-zinc-50 transition-colors flex items-center justify-between group"
                  >
                    <span className="pr-2">{starter}</span>
                    <ChevronRight className="w-4 h-4 text-zinc-500  shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, index) => (
              <div
                key={index}
                className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {msg.role === 'assistant' && (
                  <div className="w-7 h-7 rounded-md bg-zinc-800 text-zinc-300 flex items-center justify-center shrink-0 mt-0.5">
                    <Bot className="w-4 h-4" />
                  </div>
                )}

                <div
                  className={`max-w-[88%] min-w-0 overflow-hidden break-words rounded-lg px-3.5 sm:px-4.5 py-3 sm:py-3.5 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-indigo-600 text-white '
                      : 'bg-zinc-900 border border-zinc-800 text-zinc-200'
                  }`}
                >
                  {msg.role === 'user' ? (
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                  ) : msg.content ? (
                    <div className="chat-md">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>
                        {msg.content}
                      </ReactMarkdown>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 py-1 px-0.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-zinc-400 animate-pulse" style={{ animationDelay: '0ms' }} />
                      <span className="w-1.5 h-1.5 rounded-full bg-zinc-400 animate-pulse" style={{ animationDelay: '150ms' }} />
                      <span className="w-1.5 h-1.5 rounded-full bg-zinc-400 animate-pulse" style={{ animationDelay: '300ms' }} />
                    </div>
                  )}
                </div>

                {msg.role === 'user' && (
                  <div className="w-7 h-7 rounded-md bg-indigo-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                    <User className="w-4 h-4" />
                  </div>
                )}
              </div>
            ))
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Input Bar Section */}
        <div className="p-3 border-t border-zinc-800 shrink-0">
          <div className="relative flex items-center">
            <textarea
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask about code or findings…"
              rows={2}
              className="w-full resize-none rounded-lg bg-zinc-950 border border-zinc-800 px-4 py-3 pr-14 text-sm text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40 transition-colors"
            />
            <button
              onClick={() => sendMessage(input)}
              disabled={!input.trim() || isStreaming}
              className="absolute right-3 p-2.5 rounded-md bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white transition-all cursor-pointer"
              title="Send message"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>

          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 justify-between items-center text-xs text-zinc-500 px-1">
            <span className="flex items-center gap-1">
              <CornerDownLeft className="w-3 h-3 text-zinc-600" /> Enter to send, Shift+Enter for a new line
            </span>
            
          </div>
        </div>
      </div>
    </>
  );
}
