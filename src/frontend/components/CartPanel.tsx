import React from 'react';
import { Minus, Plus, ShoppingBag, Trash2, AlertTriangle, Clock, ShieldCheck } from 'lucide-react';
import { formatRupees } from '../api.ts';
import type { CartData } from '../types.ts';

interface CartPanelProps {
  cart: CartData | null;
  loading?: boolean;
  onUpdateQty: (cartItemId: number, quantity: number) => void;
  onRemoveItem: (cartItemId: number) => void;
  onPreviewOrder: () => void;
  onBrowseRestaurants: () => void;
  previewLoading?: boolean;
}

export const CartPanel: React.FC<CartPanelProps> = ({
  cart,
  loading,
  onUpdateQty,
  onRemoveItem,
  onPreviewOrder,
  onBrowseRestaurants,
  previewLoading,
}) => {
  const hasItems = Boolean(cart && cart.items.length > 0);
  const hasErrors = Boolean(cart && cart.validationErrors.length > 0);

  return (
    <div className="flex h-full flex-col bg-[#0F1318] border-l border-[#1F262E]">
      <div className="flex items-center justify-between px-5 py-4 border-b border-[#1F262E]">
        <div className="flex items-center gap-2.5">
          <ShoppingBag className="h-4 w-4 text-[#10B981]" />
          <h2 className="text-sm font-semibold text-[#E8EDF2]">Your Cart</h2>
        </div>
        {hasItems && (
          <span className="font-mono text-xs text-[#8B98A5] tabular-nums">
            {cart!.itemCount} {cart!.itemCount === 1 ? 'item' : 'items'}
          </span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4">
        {loading && !cart ? (
          <div className="space-y-3">
            <div className="h-14 rounded-lg bg-[#161C24] animate-pulse" />
            <div className="h-14 rounded-lg bg-[#161C24] animate-pulse" />
          </div>
        ) : !hasItems ? (
          <div className="flex h-full flex-col items-center justify-center text-center py-12">
            <ShoppingBag className="h-8 w-8 text-[#36414D] mb-3" />
            <p className="text-sm font-medium text-[#C2CCD6]">Your cart is empty</p>
            <p className="text-xs text-[#7F8C99] mt-1 max-w-[210px]">
              Ask Genie to recommend safe dishes or add items directly from any open menu.
            </p>
            <button
              onClick={onBrowseRestaurants}
              className="mt-5 px-4 py-2 text-xs font-medium text-[#0B0E11] bg-[#10B981] hover:bg-[#34D399] rounded-lg transition-colors whitespace-nowrap"
            >
              Browse Restaurants
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Restaurant summary */}
            {cart!.restaurant && (
              <div className="pb-4 border-b border-[#1F262E]">
                <p className="text-sm font-semibold text-[#E8EDF2]">{cart!.restaurant.name}</p>
                <p className="text-xs text-[#8B98A5] mt-0.5">
                  {cart!.restaurant.cuisine} · {cart!.restaurant.city}
                  {cart!.estimatedMinutes ? (
                    <>
                      {' · '}
                      <span className="font-mono tabular-nums text-[#14B8A6]">
                        {cart!.estimatedMinutes} min ETA
                      </span>
                    </>
                  ) : null}
                </p>
                {cart!.etaMethod === 'city_zone_approx' && (
                  <p className="text-[11px] text-[#7F8C99] mt-1 flex items-center gap-1">
                    <Clock className="h-3 w-3 shrink-0" />
                    Approximate city-zone delivery estimate
                  </p>
                )}
              </div>
            )}

            {/* Guardrail / validation warnings */}
            {hasErrors && (
              <div className="rounded-lg bg-[#2A1416] border border-[#5B252A] p-3 text-xs text-[#FCA5A5] space-y-1">
                <div className="flex items-center gap-1.5 font-medium text-[#FECACA]">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  Order blocked by safety check
                </div>
                {cart!.validationErrors.map((err, idx) => (
                  <p key={idx} className="leading-relaxed">
                    {err.message}
                  </p>
                ))}
              </div>
            )}

            {/* Items */}
            <div className="space-y-4">
              {cart!.items.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start justify-between gap-3 pb-4 border-b border-[#192028] last:border-b-0"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-[#E8EDF2] truncate">{item.name}</p>
                    <p className="text-xs text-[#7F8C99] mt-0.5 tabular-nums">
                      {formatRupees(item.unitPriceRupees)} each ·{' '}
                      {item.vegType === 'veg'
                        ? item.jainFriendly
                          ? 'Jain Veg'
                          : 'Veg'
                        : item.vegType === 'egg'
                          ? 'Egg'
                          : 'Non-veg'}
                    </p>
                    {item.allergens.length > 0 && (
                      <p className="text-[11px] text-[#8B98A5] mt-0.5">
                        Contains: {item.allergens.join(', ')}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col items-end gap-2 shrink-0">
                    <span className="font-mono text-xs font-medium text-[#E8EDF2] tabular-nums">
                      {formatRupees(item.lineTotalRupees)}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => onUpdateQty(item.id, item.quantity - 1)}
                        aria-label={`Decrease quantity of ${item.name}`}
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-[#28313C] text-[#C2CCD6] hover:bg-[#192028] transition-colors"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-6 text-center font-mono text-xs text-[#E8EDF2] tabular-nums">
                        {item.quantity}
                      </span>
                      <button
                        onClick={() => onUpdateQty(item.id, item.quantity + 1)}
                        aria-label={`Increase quantity of ${item.name}`}
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-[#28313C] text-[#C2CCD6] hover:bg-[#192028] transition-colors"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                      <button
                        onClick={() => onRemoveItem(item.id)}
                        aria-label={`Remove ${item.name}`}
                        className="ml-1 flex h-7 w-7 items-center justify-center rounded-md text-[#7F8C99] hover:text-[#F87171] hover:bg-[#2A1416] transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Totals & Preview Order CTA */}
      {hasItems && cart && (
        <div className="border-t border-[#1F262E] px-5 py-4 space-y-3 bg-[#0C1014]">
          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between text-[#9AA7B4]">
              <span>Item subtotal</span>
              <span className="font-mono tabular-nums text-[#E8EDF2]">
                {formatRupees(cart.subtotalRupees)}
              </span>
            </div>
            <div className="flex justify-between text-[#9AA7B4]">
              <span>Delivery fee (flat)</span>
              <span className="font-mono tabular-nums text-[#E8EDF2]">
                {formatRupees(cart.deliveryFeeRupees)}
              </span>
            </div>
            <div className="flex justify-between text-[#9AA7B4]">
              <span>GST ({Math.round(cart.gstRate * 100)}%)</span>
              <span className="font-mono tabular-nums text-[#E8EDF2]">
                {formatRupees(cart.taxRupees)}
              </span>
            </div>
            <div className="flex justify-between pt-2 border-t border-[#1F262E] text-sm font-semibold text-[#E8EDF2]">
              <span>Total</span>
              <span className="font-mono tabular-nums">{formatRupees(cart.totalRupees)}</span>
            </div>
          </div>

          {cart.exceedsBudget && (
            <p className="text-[11px] text-[#FBBF24] flex items-start gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              Exceeds your {formatRupees(cart.budgetRupees)} default budget. You will be asked to confirm.
            </p>
          )}

          {cart.requiresHighValueAck && (
            <p className="text-[11px] text-[#FBBF24] flex items-start gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              Order exceeds ₹2,000 and requires an extra explicit confirmation step.
            </p>
          )}

          <button
            onClick={onPreviewOrder}
            disabled={hasErrors || previewLoading}
            className="w-full py-2.5 px-4 text-sm font-semibold text-[#0B0E11] bg-[#10B981] hover:bg-[#34D399] disabled:bg-[#232B34] disabled:text-[#6B7785] rounded-lg transition-colors"
          >
            {previewLoading ? 'Generating Preview…' : 'Preview & Confirm Order'}
          </button>
          <p className="text-[11px] text-center text-[#7F8C99]">
            Preview creates a 5-minute single-use confirmation ID. No order is placed yet.
          </p>
        </div>
      )}
    </div>
  );
};
