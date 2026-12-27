import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  LogOut,
  MessageSquare,
  Package,
  ShoppingBag,
  Store,
  User,
  X,
} from 'lucide-react';
import { auth, logOut, signInWithGoogle } from './lib/firebase.ts';
import {
  apiFetch,
  formatRupees,
  getEvalSessionToken,
  setEvalSessionToken,
} from './frontend/api.ts';
import type {
  AppView,
  CartData,
  ChatMessage,
  MenuDish,
  OrderData,
  OrderPreviewData,
  ToolTrace,
  UserProfileData,
} from './frontend/types.ts';
import { LandingPage } from './frontend/components/LandingPage.tsx';
import { ChatWorkspace } from './frontend/components/ChatWorkspace.tsx';
import { RestaurantDiscovery } from './frontend/components/RestaurantDiscovery.tsx';
import { RestaurantMenuView } from './frontend/components/RestaurantMenuView.tsx';
import { CartPanel } from './frontend/components/CartPanel.tsx';
import { OrderConfirmationModal } from './frontend/components/OrderConfirmationModal.tsx';
import { OrderTracker } from './frontend/components/OrderTracker.tsx';
import { ProfileView } from './frontend/components/ProfileView.tsx';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfileData | null>(null);

  const [view, setView] = useState<AppView>('landing');
  const [selectedRestaurantId, setSelectedRestaurantId] = useState<string | null>(null);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  const [cart, setCart] = useState<CartData | null>(null);
  const [cartLoading, setCartLoading] = useState(false);
  const [orders, setOrders] = useState<OrderData[]>([]);
  const [activeOrder, setActiveOrder] = useState<OrderData | null>(null);
  const [cancellingOrder, setCancellingOrder] = useState(false);

  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState(false);

  const [activePreview, setActivePreview] = useState<OrderPreviewData | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const [replacePrompt, setReplacePrompt] = useState<{
    dish: MenuDish;
    existingName: string;
    newName: string;
  } | null>(null);

  const [toast, setToast] = useState<{ message: string; type: 'info' | 'error' } | null>(null);

  const showToast = useCallback((message: string, type: 'info' | 'error' = 'info') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const fetchCart = useCallback(async () => {
    setCartLoading(true);
    try {
      const res = await apiFetch('/api/cart');
      if (res.ok) {
        setCart(await res.json());
      }
    } finally {
      setCartLoading(false);
    }
  }, []);

  const fetchOrders = useCallback(async () => {
    const res = await apiFetch('/api/orders');
    if (res.ok) {
      const data = await res.json();
      setOrders(data.orders ?? []);
    }
  }, []);

  const syncUserSession = useCallback(async () => {
    const res = await apiFetch('/api/auth/session', { method: 'POST' });
    if (!res.ok) {
      setUser(null);
      return null;
    }
    const data = await res.json();
    setUser(data.user);
    return data.user as UserProfileData;
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        setEvalSessionToken(null);
        try {
          const synced = await syncUserSession();
          if (synced) {
            setView((prev) => (prev === 'landing' ? 'chat' : prev));
            void fetchCart();
            void fetchOrders();
          }
        } catch {
          setAuthError('Could not initialize your account session.');
        }
      } else if (!getEvalSessionToken()) {
        setUser(null);
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, [syncUserSession, fetchCart, fetchOrders]);

  // Live SSE tracking when viewing an active order
  useEffect(() => {
    if (view !== 'tracking' || !activeOrder || !user) return;
    if (activeOrder.status === 'DELIVERED' || activeOrder.status === 'CANCELLED') return;

    let aborted = false;
    const pollStream = async () => {
      try {
        const res = await apiFetch(`/api/orders/${encodeURIComponent(activeOrder.id)}/stream`);
        if (!res.ok || !res.body) return;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split('\n\n');
          buffer = parts.pop() ?? '';
          for (const part of parts) {
            const dataLine = part.split('\n').find((l) => l.startsWith('data: '));
            if (dataLine) {
              try {
                const payload = JSON.parse(dataLine.slice(6));
                if (payload.order) {
                  setActiveOrder(payload.order);
                  setOrders((prev) =>
                    prev.map((o) => (o.id === payload.order.id ? payload.order : o)),
                  );
                }
              } catch {
                // ignore malformed SSE chunk
              }
            }
          }
        }
      } catch {
        // stream closed gracefully
      }
    };

    void pollStream();
    return () => {
      aborted = true;
    };
  }, [view, activeOrder?.id, activeOrder?.status, user]);

  const handleGoogleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
      const synced = await syncUserSession();
      if (synced) {
        setView('chat');
        await Promise.all([fetchCart(), fetchOrders()]);
      }
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Google Sign-In was cancelled or failed.',
      );
    } finally {
      setAuthLoading(false);
    }
  };

  const handleStartEvalSession = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/eval/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          diet: 'veg',
          allergens: ['peanut'],
          city: 'Bengaluru',
          budget: 500,
        }),
      });
      if (!res.ok) throw new Error('Failed to create isolated demo session.');
      const { token } = (await res.json()) as { token: string };
      setEvalSessionToken(token);
      const synced = await syncUserSession();
      if (synced) {
        setView('chat');
        await Promise.all([fetchCart(), fetchOrders()]);
        showToast('Started isolated demo session (veg, no peanuts, ₹500 budget).');
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Demo session failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    setEvalSessionToken(null);
    try {
      await logOut();
    } catch {
      // ignore
    }
    setUser(null);
    setCart(null);
    setOrders([]);
    setMessages([]);
    setConversationId(undefined);
    setView('landing');
  };

  const handleAddDish = async (dish: MenuDish, replaceRestaurant = false) => {
    if (!user) {
      showToast('Please sign in first to add items to your cart.', 'error');
      return;
    }
    const res = await apiFetch('/api/cart/items', {
      method: 'POST',
      body: JSON.stringify({
        dishId: dish.id,
        quantity: 1,
        operation: 'add',
        replaceRestaurant,
      }),
    });
    const data = await res.json();
    if (res.ok && data.ok) {
      setCart(data.cart);
      setReplacePrompt(null);
      showToast(data.message || `Added ${dish.name}`);
    } else if (data.requiresRestaurantReplace) {
      setReplacePrompt({
        dish,
        existingName: data.existingRestaurant?.name ?? 'current restaurant',
        newName: data.newRestaurant?.name ?? 'new restaurant',
      });
    } else {
      showToast(data.message || data.error || 'Could not add dish.', 'error');
    }
  };

  const handleUpdateCartQty = async (cartItemId: number, quantity: number) => {
    const res = await apiFetch(`/api/cart/items/${cartItemId}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
    });
    const data = await res.json();
    if (data.cart) setCart(data.cart);
    if (!res.ok) showToast(data.message || 'Could not update quantity.', 'error');
  };

  const handleRemoveCartItem = async (cartItemId: number) => {
    const res = await apiFetch(`/api/cart/items/${cartItemId}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (data.cart) setCart(data.cart);
  };

  const handlePreviewOrder = async () => {
    setPreviewLoading(true);
    setConfirmError(null);
    try {
      const res = await apiFetch('/api/orders/preview', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      const data = (await res.json()) as OrderPreviewData;
      if (!res.ok || !data.ok) {
        showToast(data.message || 'Could not generate order preview.', 'error');
        return;
      }
      setActivePreview(data);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleConfirmPlaceOrder = async (highValueConfirmed: boolean) => {
    if (!activePreview?.confirmationId) return;
    setPlacingOrder(true);
    setConfirmError(null);
    try {
      const res = await apiFetch('/api/orders/place', {
        method: 'POST',
        body: JSON.stringify({
          confirmation_id: activePreview.confirmationId,
          high_value_confirmed: highValueConfirmed,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setConfirmError(data.message || 'Failed to place order.');
        return;
      }
      setActivePreview(null);
      setActiveOrder(data.order);
      setView('tracking');
      setMobileCartOpen(false);
      await Promise.all([fetchCart(), fetchOrders()]);
      showToast(`Order ${data.order.id} placed!`);
    } finally {
      setPlacingOrder(false);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    setCancellingOrder(true);
    try {
      const res = await apiFetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Cancelled from Twiggy Genie web app.' }),
      });
      const data = await res.json();
      if (data.order) {
        setActiveOrder(data.order);
        setOrders((prev) => prev.map((o) => (o.id === data.order.id ? data.order : o)));
      }
      if (!res.ok) {
        showToast(data.message || 'Order cannot be cancelled.', 'error');
      } else {
        showToast(`Order ${orderId} cancelled.`);
      }
    } finally {
      setCancellingOrder(false);
    }
  };

  const handleSendGenieMessage = async (text: string) => {
    if (!user || streaming) return;

    const userMsgId = `u_${Date.now()}`;
    const assistantMsgId = `a_${Date.now() + 1}`;

    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: 'user', content: text },
      { id: assistantMsgId, role: 'assistant', content: '', toolCalls: [] },
    ]);
    setStreaming(true);

    try {
      const res = await apiFetch('/api/genie/chat/stream', {
        method: 'POST',
        body: JSON.stringify({ message: text, conversationId }),
      });

      if (!res.ok || !res.body) {
        let serverError = 'Could not reach Genie streaming endpoint.';
        try {
          const errJson = (await res.json()) as { error?: string; message?: string };
          if (errJson.error || errJson.message) {
            serverError = errJson.error ?? errJson.message ?? serverError;
          }
        } catch {
          // keep default error message
        }
        throw new Error(serverError);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let receivedTerminalEvent = false;

      const processEventBlock = (raw: string) => {
        const lines = raw.split('\n');
        const eventName = lines.find((l) => l.startsWith('event: '))?.slice(7).trim();
        const dataStr = lines.find((l) => l.startsWith('data: '))?.slice(6).trim();
        if (!eventName || !dataStr) return;

        let payload: Record<string, unknown>;
        try {
          payload = JSON.parse(dataStr);
        } catch {
          return;
        }

        if (eventName === 'message_start' && typeof payload.conversationId === 'string') {
          setConversationId(payload.conversationId);
        } else if (eventName === 'tool_call_started') {
          const trace: ToolTrace = {
            id: String(payload.id ?? Math.random()),
            name: String(payload.name ?? ''),
            args: (payload.args as Record<string, unknown>) ?? {},
            isError: false,
            summary: 'Running via /mcp…',
            durationMs: 0,
            status: 'running',
          };
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? { ...m, toolCalls: [...(m.toolCalls ?? []), trace] }
                : m,
            ),
          );
        } else if (eventName === 'tool_call_completed') {
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== assistantMsgId) return m;
              const updated = (m.toolCalls ?? []).map((t) =>
                t.id === payload.id
                  ? {
                      ...t,
                      isError: Boolean(payload.isError),
                      summary: String(payload.summary ?? ''),
                      durationMs: Number(payload.durationMs ?? 0),
                      status: 'completed' as const,
                    }
                  : t,
              );
              return { ...m, toolCalls: updated };
            }),
          );
        } else if (eventName === 'cart_updated' && payload.cart) {
          setCart(payload.cart as CartData);
        } else if (eventName === 'order_preview_created') {
          const previewObj = payload as unknown as OrderPreviewData;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId ? { ...m, preview: previewObj } : m,
            ),
          );
        } else if (eventName === 'order_placed' && payload.order) {
          const placed = payload.order as OrderData;
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantMsgId ? { ...m, order: placed } : m)),
          );
          setActiveOrder(placed);
          void fetchOrders();
          void fetchCart();
        } else if (eventName === 'message_delta' && typeof payload.delta === 'string') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? { ...m, content: m.content + payload.delta }
                : m,
            ),
          );
        } else if (eventName === 'message_completed') {
          receivedTerminalEvent = true;
          if (typeof payload.conversationId === 'string') {
            setConversationId(payload.conversationId);
          }
          if (typeof payload.reply === 'string') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, content: payload.reply as string }
                  : m,
              ),
            );
          }
        } else if (eventName === 'error') {
          receivedTerminalEvent = true;
          const errMsg = String(payload.message ?? 'Genie encountered an error.');
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    content: `Error: ${errMsg}`,
                    toolCalls: (m.toolCalls ?? []).map((t) =>
                      t.status === 'running'
                        ? { ...t, status: 'completed' as const, isError: true, summary: 'Interrupted' }
                        : t,
                    ),
                  }
                : m,
            ),
          );
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';
        for (const raw of events) {
          processEventBlock(raw);
        }
      }

      if (buffer.trim()) {
        processEventBlock(buffer);
      }

      if (!receivedTerminalEvent) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId && !m.content.trim()
              ? {
                  ...m,
                  content: 'Error: The connection closed before Genie finished responding. Please try again.',
                  toolCalls: (m.toolCalls ?? []).map((t) =>
                    t.status === 'running'
                      ? { ...t, status: 'completed' as const, isError: true, summary: 'Connection closed' }
                      : t,
                  ),
                }
              : m,
          ),
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error.';
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                content: `Error: ${msg}`,
                toolCalls: (m.toolCalls ?? []).map((t) =>
                  t.status === 'running'
                    ? { ...t, status: 'completed' as const, isError: true, summary: 'Failed' }
                    : t,
                ),
              }
            : m,
        ),
      );
    } finally {
      setStreaming(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0B0E11] flex items-center justify-center text-sm text-[#8B98A5]">
        Loading Twiggy Genie…
      </div>
    );
  }

  // Landing view when unauthenticated (or guest exploring restaurants)
  if (!user && view !== 'restaurants' && view !== 'menu') {
    return (
      <LandingPage
        onGoogleSignIn={handleGoogleSignIn}
        onDemoEvalSession={handleStartEvalSession}
        onExploreGuest={() => setView('restaurants')}
        authLoading={authLoading}
        authError={authError}
      />
    );
  }

  const navItems: Array<{ id: AppView; label: string; icon: typeof MessageSquare }> = [
    { id: 'chat', label: 'Genie Chat', icon: MessageSquare },
    { id: 'restaurants', label: 'Restaurants', icon: Store },
    { id: 'orders', label: 'Orders', icon: Package },
    { id: 'profile', label: 'Profile & MCP', icon: User },
  ];

  const handleNavClick = (id: AppView) => {
    if (!user && id !== 'restaurants') {
      setView('landing');
      return;
    }
    setView(id);
    if (id === 'orders' && user) void fetchOrders();
  };

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#0B0E11] text-[#E8EDF2] flex">
      {/* Left Sidebar (Desktop) */}
      <aside className="hidden md:flex w-60 shrink-0 flex-col border-r border-[#1F262E] bg-[#0D1116]">
        <div className="px-5 py-5 border-b border-[#192028]">
          <button
            onClick={() => setView(user ? 'chat' : 'landing')}
            className="text-lg font-bold tracking-tight text-[#E8EDF2]"
          >
            Twiggy Genie
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              view === item.id ||
              (item.id === 'restaurants' && view === 'menu') ||
              (item.id === 'orders' && view === 'tracking');
            return (
              <button
                key={item.id}
                onClick={() => handleNavClick(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#16231F] text-[#34D399]'
                    : 'text-[#9AA7B4] hover:text-[#E8EDF2] hover:bg-[#141A21]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#192028] space-y-3">
          {user ? (
            <>
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#E8EDF2] truncate">
                  {user.displayName || user.email}
                </p>
                <p className="text-[11px] text-[#7F8C99] capitalize">
                  {user.profile.diet} · {user.profile.city}
                </p>
              </div>
              <button
                onClick={handleSignOut}
                className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg border border-[#232B34] text-xs text-[#9AA7B4] hover:text-[#E8EDF2] hover:bg-[#151B22] transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            </>
          ) : (
            <button
              onClick={handleGoogleSignIn}
              className="w-full py-2.5 px-3 rounded-lg bg-[#10B981] hover:bg-[#34D399] text-xs font-semibold text-[#0B0E11] transition-colors"
            >
              Sign in with Google
            </button>
          )}
        </div>
      </aside>

      {/* Center Content Column */}
      <div className="flex-1 min-w-0 flex flex-col h-full">
        {/* Mobile Header */}
        <header className="md:hidden flex items-center justify-between px-4 py-3 border-b border-[#1F262E] bg-[#0D1116] shrink-0">
          <span className="text-base font-bold text-[#E8EDF2]">Twiggy Genie</span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => handleNavClick('chat')}
              className={`p-2 rounded-lg ${view === 'chat' ? 'text-[#10B981]' : 'text-[#9AA7B4]'}`}
              aria-label="Chat"
            >
              <MessageSquare className="h-4 w-4" />
            </button>
            <button
              onClick={() => handleNavClick('restaurants')}
              className={`p-2 rounded-lg ${view === 'restaurants' || view === 'menu' ? 'text-[#10B981]' : 'text-[#9AA7B4]'}`}
              aria-label="Restaurants"
            >
              <Store className="h-4 w-4" />
            </button>
            <button
              onClick={() => handleNavClick('orders')}
              className={`p-2 rounded-lg ${view === 'orders' || view === 'tracking' ? 'text-[#10B981]' : 'text-[#9AA7B4]'}`}
              aria-label="Orders"
            >
              <Package className="h-4 w-4" />
            </button>
            <button
              onClick={() => setMobileCartOpen(true)}
              className="relative p-2 rounded-lg text-[#E8EDF2]"
              aria-label="Open Cart"
            >
              <ShoppingBag className="h-4 w-4" />
              {cart && cart.itemCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 h-4 min-w-[16px] px-1 rounded-full bg-[#10B981] text-[#0B0E11] text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {cart.itemCount}
                </span>
              )}
            </button>
          </div>
        </header>

        {/* Active View */}
        <main className="flex-1 min-h-0 overflow-y-auto">
          {view === 'chat' && user && (
            <ChatWorkspace
              user={user}
              messages={messages}
              streaming={streaming}
              onSendMessage={handleSendGenieMessage}
              onResetChat={() => {
                setConversationId(undefined);
                setMessages([]);
              }}
              onOpenPreview={(p) => {
                setConfirmError(null);
                setActivePreview(p);
              }}
              onTrackOrder={(ord) => {
                setActiveOrder(ord);
                setView('tracking');
              }}
            />
          )}

          {view === 'restaurants' && (
            <RestaurantDiscovery
              user={user}
              onSelectRestaurant={(id) => {
                setSelectedRestaurantId(id);
                setView('menu');
              }}
            />
          )}

          {view === 'menu' && selectedRestaurantId && (
            <RestaurantMenuView
              restaurantId={selectedRestaurantId}
              onBack={() => setView('restaurants')}
              onAddDish={(dish) => void handleAddDish(dish)}
            />
          )}

          {view === 'orders' && (
            <div className="max-w-4xl mx-auto p-6 space-y-6">
              <h1 className="text-2xl font-semibold text-[#E8EDF2]">Your Orders</h1>
              {orders.length === 0 ? (
                <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-12 text-center space-y-3">
                  <p className="text-sm text-[#DCE4EC]">No orders placed yet.</p>
                  <button
                    onClick={() => setView('chat')}
                    className="px-4 py-2 text-xs font-semibold text-[#0B0E11] bg-[#10B981] hover:bg-[#34D399] rounded-lg"
                  >
                    Ask Genie to Order
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-[#192028] rounded-xl border border-[#1F262E] bg-[#11161C] overflow-hidden">
                  {orders.map((ord) => (
                    <button
                      key={ord.id}
                      onClick={() => {
                        setActiveOrder(ord);
                        setView('tracking');
                      }}
                      className="w-full p-5 flex items-center justify-between gap-4 text-left hover:bg-[#151B22] transition-colors"
                    >
                      <div>
                        <p className="text-sm font-semibold text-[#E8EDF2]">
                          {ord.restaurantName}{' '}
                          <span className="font-mono text-xs text-[#7F8C99] ml-2">{ord.id}</span>
                        </p>
                        <p className="text-xs text-[#8B98A5] mt-1">
                          {ord.status.replace(/_/g, ' ')} · {ord.items.length} line item(s) ·{' '}
                          {new Date(ord.placedAt).toLocaleString()}
                        </p>
                      </div>
                      <span className="font-mono text-sm font-semibold text-[#10B981] tabular-nums shrink-0">
                        {formatRupees(ord.totalRupees)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {view === 'tracking' && activeOrder && (
            <OrderTracker
              order={activeOrder}
              onCancel={(id) => void handleCancelOrder(id)}
              cancelling={cancellingOrder}
              onBack={() => setView('orders')}
            />
          )}

          {view === 'profile' && user && (
            <ProfileView
              user={user}
              onProfileUpdated={(updated) => {
                setUser(updated);
                void fetchCart();
              }}
            />
          )}
        </main>
      </div>

      {/* Right Persistent Live Cart Panel (Desktop) */}
      {user && (
        <aside className="hidden xl:block w-80 shrink-0 h-full">
          <CartPanel
            cart={cart}
            loading={cartLoading}
            onUpdateQty={(id, qty) => void handleUpdateCartQty(id, qty)}
            onRemoveItem={(id) => void handleRemoveCartItem(id)}
            onPreviewOrder={() => void handlePreviewOrder()}
            onBrowseRestaurants={() => setView('restaurants')}
            previewLoading={previewLoading}
          />
        </aside>
      )}

      {/* Mobile Cart Drawer */}
      {mobileCartOpen && user && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/70 xl:hidden">
          <div className="relative w-full max-w-sm h-full bg-[#0F1318]">
            <button
              onClick={() => setMobileCartOpen(false)}
              aria-label="Close cart"
              className="absolute top-3 right-3 z-10 h-8 w-8 flex items-center justify-center rounded-lg text-[#9AA7B4] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
            <CartPanel
              cart={cart}
              loading={cartLoading}
              onUpdateQty={(id, qty) => void handleUpdateCartQty(id, qty)}
              onRemoveItem={(id) => void handleRemoveCartItem(id)}
              onPreviewOrder={() => void handlePreviewOrder()}
              onBrowseRestaurants={() => {
                setMobileCartOpen(false);
                setView('restaurants');
              }}
              previewLoading={previewLoading}
            />
          </div>
        </div>
      )}

      {/* Cross-Restaurant Replace Approval Modal */}
      {replacePrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#26303B] bg-[#12161B] p-6 space-y-4">
            <h2 className="text-base font-semibold text-[#E8EDF2]">Replace cart items?</h2>
            <p className="text-sm text-[#9AA7B4] leading-relaxed">
              Your cart currently contains items from <strong className="text-[#E8EDF2]">{replacePrompt.existingName}</strong>.
              Single-restaurant checkout requires clearing your cart before adding{' '}
              <strong className="text-[#E8EDF2]">{replacePrompt.dish.name}</strong> from{' '}
              <strong className="text-[#E8EDF2]">{replacePrompt.newName}</strong>.
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                onClick={() => setReplacePrompt(null)}
                className="px-4 py-2 text-xs font-medium text-[#C2CCD6] border border-[#2A333E] rounded-lg"
              >
                Keep Existing Cart
              </button>
              <button
                onClick={() => void handleAddDish(replacePrompt.dish, true)}
                className="px-4 py-2 text-xs font-semibold text-[#0B0E11] bg-[#10B981] hover:bg-[#34D399] rounded-lg"
              >
                Replace Cart
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Explicit Order Confirmation Modal */}
      <OrderConfirmationModal
        preview={activePreview}
        placing={placingOrder}
        error={confirmError}
        onConfirm={(hv) => void handleConfirmPlaceOrder(hv)}
        onClose={() => setActivePreview(null)}
      />

      {/* Toast Feedback */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 max-w-sm rounded-lg border px-4 py-3 text-xs font-medium shadow-xl ${
            toast.type === 'error'
              ? 'border-[#7F1D1D] bg-[#241315] text-[#FECACA]'
              : 'border-[#1E3B31] bg-[#0D1A15] text-[#A7F3D0]'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
