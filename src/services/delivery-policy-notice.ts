export const OPEN_DELIVERY_POLICY_NOTICE = 'sob:open-delivery-policy-notice';

export function openDeliveryPolicyNotice() {
  window.dispatchEvent(new Event(OPEN_DELIVERY_POLICY_NOTICE));
}
