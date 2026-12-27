import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, ShieldCheck, X } from 'lucide-react';
import { formatRupees } from '../api.ts';
import type { OrderPreviewData } from '../types.ts';

interface OrderConfirmationModalProps {
  preview: OrderPreviewData | null;
  placing?: boolean;
  error?: string | null;
  onConfirm: (highValueConfirmed: boolean) => void;
  onClose: () => void;
}

export const OrderConfirmationModal: React.FC<OrderConfirmationModalProps> = ({
  preview,
  placing,
  error,
  onConfirm,
  onClose,
}) => {
  const [highValueChecked, setHighValueChecked] = useState(false);

  if (!preview || !preview.ok || !preview.summary) return null;

  const { summary, confirmationId, expiresAt, requiresHighValueAck, requiresBudgetApproval } =
    preview;
  const needsExtraAck = Boolean(requiresHighValueAck);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Confirm Order"
    >
      <div className="w-full max-w-lg rounded-xl border border-[#26303B] bg-[#12161B] text-[#E8EDF2] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#1F262E]">
          <div>
            <h2 className="text-base font-semibold">Review & Confirm Order</h2>
            <p className="text-xs text-[#8B98A5] mt-0.5">
              {summary.restaurant?.name} · {summary.restaurant?.city}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close confirmation dialog"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8B98A5] hover:bg-[#1C232B] hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-6 py-5 space-y-4 max-h-[65vh] overflow-y-auto">
          {/* Items snapshot */}
          <div className="space-y-2.5">
            {summary.items.map((item) => (
              <div key={item.dishId} className="flex justify-between text-sm">
                <div className="min-w-0 pr-4">
                  <span className="font-mono text-xs text-[#10B981] mr-2 tabular-nums">
                    {item.quantity}×
                  </span>
                  <span className="text-[#E8EDF2]">{item.name}</span>
                </div>
                <span className="font-mono text-xs text-[#C2CCD6] tabular-nums shrink-0">
                  {formatRupees(item.lineTotalRupees)}
                </span>
              </div>
            ))}
          </div>

          {/* Breakdown */}
          <div className="border-t border-[#1F262E] pt-3 space-y-1.5 text-xs">
            <div className="flex justify-between text-[#9AA7B4]">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums text-[#E8EDF2]">
                {formatRupees(summary.subtotalRupees)}
              </span>
            </div>
            <div className="flex justify-between text-[#9AA7B4]">
              <span>Delivery fee (flat)</span>
              <span className="font-mono tabular-nums text-[#E8EDF2]">
                {formatRupees(summary.deliveryFeeRupees)}
              </span>
            </div>
            <div className="flex justify-between text-[#9AA7B4]">
              <span>GST (5%)</span>
              <span className="font-mono tabular-nums text-[#E8EDF2]">
                {formatRupees(summary.taxRupees)}
              </span>
            </div>
            <div className="flex justify-between pt-2 border-t border-[#1F262E] text-sm font-semibold">
              <span>Final Total</span>
              <span className="font-mono tabular-nums text-[#10B981]">
                {summary.totalFormatted}
              </span>
            </div>
          </div>

          {/* Delivery & confirmation metadata */}
          <div className="rounded-lg bg-[#0D1116] border border-[#1F262E] p-3 text-xs space-y-1.5 text-[#9AA7B4]">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-[#14B8A6]" />
                Estimated Delivery
              </span>
              <span className="font-mono text-[#E8EDF2] tabular-nums">
                {summary.estimatedMinutes ?? 25} mins
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Deliver to</span>
              <span className="text-[#E8EDF2] text-right truncate max-w-[260px]">
                {summary.deliveryAddress}
              </span>
            </div>
            {confirmationId && (
              <div className="flex justify-between gap-2 pt-1.5 border-t border-[#192028]">
                <span>Confirmation ID</span>
                <span className="font-mono text-[11px] text-[#C2CCD6]">{confirmationId}</span>
              </div>
            )}
            {expiresAt && (
              <div className="flex justify-between gap-2">
                <span>Expires at</span>
                <span className="font-mono text-[11px] text-[#8B98A5] tabular-nums">
                  {new Date(expiresAt).toLocaleTimeString()}
                </span>
              </div>
            )}
          </div>

          {requiresBudgetApproval && (
            <div className="rounded-lg bg-[#2A2010] border border-[#5A421A] p-3 text-xs text-[#FCD34D] flex gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <p>
                This total exceeds your default profile budget. Confirming below explicitly
                approves the revised total.
              </p>
            </div>
          )}

          {needsExtraAck && (
            <label className="flex items-start gap-2.5 rounded-lg bg-[#2A2010] border border-[#6E4E1B] p-3 text-xs text-[#FDE68A] cursor-pointer">
              <input
                type="checkbox"
                checked={highValueChecked}
                onChange={(e) => setHighValueChecked(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#10B981]"
              />
              <span>
                <strong className="font-semibold">Extra confirmation required (&gt; ₹2,000):</strong>{' '}
                I explicitly approve placing this high-value order for{' '}
                <span className="font-mono tabular-nums">{summary.totalFormatted}</span>.
              </span>
            </label>
          )}

          {error && (
            <div className="rounded-lg bg-[#2A1416] border border-[#5B252A] p-3 text-xs text-[#FCA5A5]">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-[#1F262E] bg-[#0D1116]">
          <button
            onClick={onClose}
            disabled={placing}
            className="px-4 py-2 text-xs font-medium text-[#C2CCD6] border border-[#2A333E] hover:bg-[#192028] rounded-lg transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={() => onConfirm(needsExtraAck ? highValueChecked : false)}
            disabled={placing || (needsExtraAck && !highValueChecked)}
            className="flex items-center gap-2 px-5 py-2 text-xs font-semibold text-[#0B0E11] bg-[#10B981] hover:bg-[#34D399] disabled:bg-[#232B34] disabled:text-[#6B7785] rounded-lg transition-colors"
          >
            {needsExtraAck ? (
              <ShieldCheck className="h-3.5 w-3.5" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" />
            )}
            {placing ? 'Placing Order…' : `Confirm & Place (${summary.totalFormatted})`}
          </button>
        </div>
      </div>
    </div>
  );
};
