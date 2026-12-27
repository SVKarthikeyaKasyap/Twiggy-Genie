export type ConversationState =
  | 'IDLE'
  | 'DISCOVERING'
  | 'CART_READY'
  | 'PREVIEW_SHOWN'
  | 'HIGH_VALUE_CONFIRM'
  | 'ORDERED';

/**
 * Deterministic check for explicit user confirmation.
 * Vague replies or modification requests never pass as order approval.
 */
export function isExplicitAffirmativeConfirmation(message: string): boolean {
  const normalized = message.trim().toLowerCase();
  if (!normalized) return false;

  // Reject messages containing modification / negation / question cues
  if (
    /\b(no|cancel|wait|change|swap|replace|remove|instead|make it|add|cheaper|less spicy|more|don't|dont|not yet|hold on|actually|but|except)\b|\?/.test(
      normalized,
    )
  ) {
    return false;
  }

  return /^(yes|yeah|yep|confirm|confirmed|confirm order|go ahead|place it|place order|place the order|proceed|approved|approve|ok confirm|okay confirm|do it|yes please|yes,?\s*(place|confirm|go ahead|proceed).*)\b[.!]*$/i.test(
    normalized,
  ) || /\b(confirm and place|place the order|i confirm|yes,? place order|approve.*over\s*₹?\s*2,?000)\b/i.test(normalized);
}

export function nextStateAfterTool(
  current: ConversationState,
  toolName: string,
  resultData: unknown,
  isError: boolean,
): ConversationState {
  if (isError) return current;
  const obj =
    resultData && typeof resultData === 'object' ? (resultData as Record<string, unknown>) : {};

  switch (toolName) {
    case 'search_restaurants':
    case 'get_menu':
      return current === 'ORDERED' || current === 'IDLE' ? 'DISCOVERING' : current;
    case 'add_to_cart':
      return obj.ok === true ? 'CART_READY' : current;
    case 'preview_order':
      if (obj.ok === true) {
        return obj.requiresHighValueAck ? 'HIGH_VALUE_CONFIRM' : 'PREVIEW_SHOWN';
      }
      return current;
    case 'place_order':
      return obj.ok === true ? 'ORDERED' : current;
    case 'cancel_order':
      return 'IDLE';
    default:
      return current;
  }
}
