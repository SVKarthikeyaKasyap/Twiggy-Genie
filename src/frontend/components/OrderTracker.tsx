import React from 'react';
import { Check, Clock, XCircle, Ban } from 'lucide-react';
import { formatRupees } from '../api.ts';
import type { OrderData, OrderStatus } from '../types.ts';

const LIFECYCLE_STEPS: Array<{ key: OrderStatus; label: string }> = [
  { key: 'PLACED', label: 'Placed' },
  { key: 'ACCEPTED', label: 'Accepted' },
  { key: 'PREPARING', label: 'Preparing' },
  { key: 'OUT_FOR_DELIVERY', label: 'Out for Delivery' },
  { key: 'DELIVERED', label: 'Delivered' },
];

interface OrderTrackerProps {
  order: OrderData;
  onCancel?: (orderId: string) => void;
  cancelling?: boolean;
  onBack?: () => void;
}

export const OrderTracker: React.FC<OrderTrackerProps> = ({
  order,
  onCancel,
  cancelling,
  onBack,
}) => {
  const isCancelled = order.status === 'CANCELLED';
  const activeIndex = LIFECYCLE_STEPS.findIndex((s) => s.key === order.status);

  return (
    <div className="max-w-3xl mx-auto p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#1F262E]">
        <div>
          {onBack && (
            <button
              onClick={onBack}
              className="text-xs text-[#8B98A5] hover:text-[#E8EDF2] mb-2 transition-colors"
            >
              ← Back to orders
            </button>
          )}
          <h1 className="text-xl font-semibold text-[#E8EDF2]">
            Order <span className="font-mono text-[#10B981]">{order.id}</span>
          </h1>
          <p className="text-sm text-[#8B98A5] mt-1">
            {order.restaurantName} · {order.restaurantCity} ·{' '}
            <span className="font-mono tabular-nums text-[#E8EDF2]">{order.totalFormatted}</span>
          </p>
        </div>

        <div className="flex items-center gap-3">
          {order.canCancel && onCancel && (
            <button
              onClick={() => onCancel(order.id)}
              disabled={cancelling}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#FCA5A5] border border-[#5B252A] bg-[#241315] hover:bg-[#331A1D] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <Ban className="h-3.5 w-3.5" />
              {cancelling ? 'Cancelling…' : 'Cancel Order'}
            </button>
          )}
        </div>
      </div>

      {/* Status Timeline */}
      {isCancelled ? (
        <div className="rounded-xl border border-[#5B252A] bg-[#1F1113] p-5 flex items-start gap-3">
          <XCircle className="h-5 w-5 text-[#F87171] shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-[#FECACA]">Order Cancelled</p>
            <p className="text-xs text-[#FCA5A5] mt-1">
              {order.cancellationReason || 'This order was cancelled while eligible.'}
            </p>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-6">
          <div className="flex items-center justify-between mb-6">
            <div>
              <p className="text-xs text-[#8B98A5]">Current Status</p>
              <p className="text-base font-semibold text-[#10B981] mt-0.5">
                {LIFECYCLE_STEPS[activeIndex]?.label ?? order.status}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-[#8B98A5] flex items-center justify-end gap-1">
                <Clock className="h-3.5 w-3.5" />
                Est. Delivery
              </p>
              <p className="font-mono text-sm text-[#E8EDF2] tabular-nums mt-0.5">
                {order.estimatedMinutes} mins
              </p>
            </div>
          </div>

          <div className="grid grid-cols-5 gap-2">
            {LIFECYCLE_STEPS.map((step, idx) => {
              const completed = idx <= activeIndex;
              const isCurrent = idx === activeIndex;
              return (
                <div key={step.key} className="space-y-2">
                  <div
                    className={`h-1.5 rounded-full transition-colors ${
                      completed ? 'bg-[#10B981]' : 'bg-[#222A33]'
                    }`}
                  />
                  <div className="flex items-center gap-1.5">
                    {completed && <Check className="h-3 w-3 text-[#10B981] shrink-0" />}
                    <span
                      className={`text-[11px] truncate ${
                        isCurrent
                          ? 'text-[#E8EDF2] font-semibold'
                          : completed
                            ? 'text-[#9AA7B4]'
                            : 'text-[#5C6875]'
                      }`}
                    >
                      {step.label}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
          {!order.canCancel && order.status !== 'DELIVERED' && (
            <p className="mt-5 text-xs text-[#8B98A5]">
              Cancellation is closed because the kitchen has already started preparing your order.
            </p>
          )}
        </div>
      )}

      {/* Event History */}
      <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-6 space-y-4">
        <h2 className="text-sm font-semibold text-[#E8EDF2]">Status Timeline</h2>
        <div className="divide-y divide-[#192028]">
          {order.events.map((ev) => (
            <div key={ev.id} className="flex items-start justify-between gap-4 py-3 text-xs">
              <div>
                <p className="font-medium text-[#E8EDF2]">{ev.toStatus.replace(/_/g, ' ')}</p>
                <p className="text-[#8B98A5] mt-0.5">{ev.note}</p>
              </div>
              <span className="font-mono text-[11px] text-[#7F8C99] tabular-nums shrink-0">
                {new Date(ev.occurredAt).toLocaleTimeString()}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Items snapshot */}
      <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-6 space-y-3">
        <h2 className="text-sm font-semibold text-[#E8EDF2]">Order Items Snapshot</h2>
        <div className="divide-y divide-[#192028]">
          {order.items.map((item) => (
            <div key={item.id} className="flex justify-between py-2.5 text-sm">
              <span>
                <span className="font-mono text-xs text-[#10B981] mr-2 tabular-nums">
                  {item.quantity}×
                </span>
                {item.name}
              </span>
              <span className="font-mono text-xs text-[#C2CCD6] tabular-nums">
                {formatRupees(item.lineTotalRupees)}
              </span>
            </div>
          ))}
        </div>
        <div className="border-t border-[#1F262E] pt-3 space-y-1 text-xs text-[#9AA7B4]">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span className="font-mono tabular-nums">{formatRupees(order.subtotalRupees)}</span>
          </div>
          <div className="flex justify-between">
            <span>Delivery fee</span>
            <span className="font-mono tabular-nums">{formatRupees(order.deliveryFeeRupees)}</span>
          </div>
          <div className="flex justify-between">
            <span>GST (5%)</span>
            <span className="font-mono tabular-nums">{formatRupees(order.taxRupees)}</span>
          </div>
          <div className="flex justify-between pt-2 text-sm font-semibold text-[#E8EDF2]">
            <span>Total Paid</span>
            <span className="font-mono tabular-nums">{order.totalFormatted}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
