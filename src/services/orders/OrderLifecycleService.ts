import { supabase } from '@/lib/supabase'
import { getCanonicalOrderRef } from '@/lib/orderCanonical'
import type { AuthoritativeOrder } from './OrderTypes'
import { OrderRepository } from './OrderRepository'
import { OrderCache } from './OrderCache'
import { OrderSyncManager } from './OrderSyncManager'

export interface LifecycleActionResult {
  success: boolean
  order?: AuthoritativeOrder
  already_collected?: boolean
  already_delivered?: boolean
  error?: string
  message?: string
}

/**
 * OrderLifecycleService
 * High-level typed service executing transactional, atomic order lifecycle transitions via PostgreSQL RPCs.
 * Ensures concurrency safety (FOR UPDATE locks), idempotency, and immediate cache & realtime dispatch.
 */
export class OrderLifecycleService {
  /**
   * 1. Confirm Rider Collection (Rider Collect)
   * Atomically sets delivery_status='In Transit', packaging_status='packaged',
   * pickup_at=now(), and records the rider trip ledger entry in app_settings.
   */
  static async confirmRiderCollection(orderIdOrRef: string | number): Promise<LifecycleActionResult> {
    const canonicalRef = getCanonicalOrderRef(orderIdOrRef) || String(orderIdOrRef).trim()
    if (!canonicalRef) {
      return { success: false, error: 'invalid_id', message: 'Order reference required' }
    }

    try {
      const { data, error } = await supabase.rpc('confirm_rider_collection', {
        p_order_ref: canonicalRef,
      })

      if (error) {
        console.warn(`[OrderLifecycleService] confirm_rider_collection RPC error: ${error.message}. Falling back to OrderRepository.`, error)
        return this.fallbackRiderCollection(canonicalRef)
      }

      const res = data as any
      if (!res?.success) {
        return {
          success: false,
          error: res?.error || 'rpc_failed',
          message: res?.message || 'Failed to confirm rider collection',
        }
      }

      const confirmedOrder = res.order as AuthoritativeOrder
      if (confirmedOrder) {
        OrderCache.putOrder(confirmedOrder).catch(() => {})
        OrderSyncManager.broadcastLifecycleUpdate(confirmedOrder).catch(() => {})
      }

      return {
        success: true,
        order: confirmedOrder,
        already_collected: Boolean(res.already_collected),
      }
    } catch (err: any) {
      console.error(`[OrderLifecycleService] Exception in confirmRiderCollection:`, err)
      return this.fallbackRiderCollection(canonicalRef)
    }
  }

  /**
   * 2. Mark Order Delivered
   * Atomically sets delivery_status='Delivered', status='delivered', packaging_status='packaged',
   * delivered_at=now(), and updates the rider trip ledger in app_settings.
   */
  static async markOrderDelivered(orderIdOrRef: string | number): Promise<LifecycleActionResult> {
    const canonicalRef = getCanonicalOrderRef(orderIdOrRef) || String(orderIdOrRef).trim()
    if (!canonicalRef) {
      return { success: false, error: 'invalid_id', message: 'Order reference required' }
    }

    try {
      const { data, error } = await supabase.rpc('mark_order_delivered', {
        p_order_ref: canonicalRef,
      })

      if (error) {
        console.warn(`[OrderLifecycleService] mark_order_delivered RPC error: ${error.message}. Falling back to OrderRepository.`, error)
        return this.fallbackMarkDelivered(canonicalRef)
      }

      const res = data as any
      if (!res?.success) {
        return {
          success: false,
          error: res?.error || 'rpc_failed',
          message: res?.message || 'Failed to mark order delivered',
        }
      }

      const confirmedOrder = res.order as AuthoritativeOrder
      if (confirmedOrder) {
        OrderCache.putOrder(confirmedOrder).catch(() => {})
        OrderSyncManager.broadcastLifecycleUpdate(confirmedOrder).catch(() => {})
      }

      return {
        success: true,
        order: confirmedOrder,
        already_delivered: Boolean(res.already_delivered),
      }
    } catch (err: any) {
      console.error(`[OrderLifecycleService] Exception in markOrderDelivered:`, err)
      return this.fallbackMarkDelivered(canonicalRef)
    }
  }

  /**
   * 2b. Verify Customer 4-Digit Delivery PIN & Complete Delivery
   */
  static async verifyAndCompleteDelivery(
    orderIdOrRef: string | number,
    pin: string,
    verifiedBy?: string,
    overrideReason?: string
  ): Promise<LifecycleActionResult> {
    const canonicalRef = getCanonicalOrderRef(orderIdOrRef) || String(orderIdOrRef).trim()
    if (!canonicalRef) {
      return { success: false, error: 'invalid_id', message: 'Order reference required' }
    }

    const cleanPin = String(pin || '').replace(/\D/g, '').trim()
    const cleanOverride = String(overrideReason || '').trim()
    if (!cleanOverride && cleanPin.length !== 4) {
      return {
        success: false,
        error: 'invalid_pin',
        message: 'Enter the customer\'s 4-digit delivery PIN before confirming handover.',
      }
    }

    try {
      const { data, error } = await supabase.rpc('verify_and_complete_delivery', {
        p_order_ref: canonicalRef,
        p_pin: cleanPin || null,
        p_verified_by: verifiedBy || null,
        p_override_reason: cleanOverride || null,
      })

      if (error) {
        return {
          success: false,
          error: 'rpc_error',
          message: error.message || 'Could not verify customer delivery PIN',
        }
      }

      const res = data as any
      if (!res?.success) {
        return {
          success: false,
          error: res?.error || 'invalid_pin',
          message: res?.message || 'Invalid customer delivery PIN',
        }
      }

      const confirmedOrder = res.order as AuthoritativeOrder
      if (confirmedOrder) {
        OrderCache.putOrder(confirmedOrder).catch(() => {})
        OrderSyncManager.broadcastLifecycleUpdate(confirmedOrder).catch(() => {})
      }

      return {
        success: true,
        order: confirmedOrder,
        already_delivered: Boolean(res.already_delivered),
      }
    } catch (err: any) {
      return {
        success: false,
        error: 'exception',
        message: err?.message || 'Unexpected error verifying delivery PIN',
      }
    }
  }

  /**
   * 3. Accept Order Delivery (Rider)
   * Rider acknowledges delivery assignment and transitions to In Transit.
   */
  static async acceptOrderDelivery(orderIdOrRef: string | number): Promise<LifecycleActionResult> {
    const canonicalRef = getCanonicalOrderRef(orderIdOrRef) || String(orderIdOrRef).trim()
    if (!canonicalRef) {
      return { success: false, error: 'invalid_id', message: 'Order reference required' }
    }

    try {
      const { data, error } = await supabase.rpc('accept_order_delivery', {
        p_order_ref: canonicalRef,
      })

      if (error) {
        console.warn(`[OrderLifecycleService] accept_order_delivery RPC error: ${error.message}. Falling back to OrderRepository.`, error)
        return this.fallbackAcceptDelivery(canonicalRef)
      }

      const res = data as any
      if (!res?.success) {
        return {
          success: false,
          error: res?.error || 'rpc_failed',
          message: res?.message || 'Failed to accept order delivery',
        }
      }

      const confirmedOrder = res.order as AuthoritativeOrder
      if (confirmedOrder) {
        OrderCache.putOrder(confirmedOrder).catch(() => {})
        OrderSyncManager.broadcastLifecycleUpdate(confirmedOrder).catch(() => {})
      }

      return {
        success: true,
        order: confirmedOrder,
      }
    } catch (err: any) {
      console.error(`[OrderLifecycleService] Exception in acceptOrderDelivery:`, err)
      return this.fallbackAcceptDelivery(canonicalRef)
    }
  }

  /**
   * 4. Decline Order Delivery (Rider)
   * Rider declines assignment; resets delivery_status to 'Ready for Dispatch' and clears rider fields.
   */
  static async declineOrderDelivery(
    orderIdOrRef: string | number,
    reason: string = ''
  ): Promise<LifecycleActionResult> {
    const canonicalRef = getCanonicalOrderRef(orderIdOrRef) || String(orderIdOrRef).trim()
    if (!canonicalRef) {
      return { success: false, error: 'invalid_id', message: 'Order reference required' }
    }

    try {
      const { data, error } = await supabase.rpc('decline_order_delivery', {
        p_order_ref: canonicalRef,
        p_reason: reason,
      })

      if (error) {
        console.warn(`[OrderLifecycleService] decline_order_delivery RPC error: ${error.message}. Falling back to OrderRepository.`, error)
        return this.fallbackDeclineDelivery(canonicalRef, reason)
      }

      const res = data as any
      if (!res?.success) {
        return {
          success: false,
          error: res?.error || 'rpc_failed',
          message: res?.message || 'Failed to decline order delivery',
        }
      }

      const confirmedOrder = res.order as AuthoritativeOrder
      if (confirmedOrder) {
        OrderCache.putOrder(confirmedOrder).catch(() => {})
        OrderSyncManager.broadcastLifecycleUpdate(confirmedOrder).catch(() => {})
      }

      return {
        success: true,
        order: confirmedOrder,
      }
    } catch (err: any) {
      console.error(`[OrderLifecycleService] Exception in declineOrderDelivery:`, err)
      return this.fallbackDeclineDelivery(canonicalRef, reason)
    }
  }

  /**
   * 5. Confirm Order Packaging (Kitchen Pack-Out)
   * Sets packaging_status='packaged', packaged_at=now(), and records packaged_by.
   */
  static async confirmOrderPackaging(
    orderIdOrRef: string | number,
    staffName: string = 'Packaging Staff'
  ): Promise<LifecycleActionResult> {
    const canonicalRef = getCanonicalOrderRef(orderIdOrRef) || String(orderIdOrRef).trim()
    if (!canonicalRef) {
      return { success: false, error: 'invalid_id', message: 'Order reference required' }
    }

    try {
      const { data, error } = await supabase.rpc('confirm_order_packaging', {
        p_order_ref: canonicalRef,
        p_staff_name: staffName || 'Packaging Staff',
      })

      if (error) {
        console.warn(`[OrderLifecycleService] confirm_order_packaging RPC error: ${error.message}. Falling back to OrderRepository.`, error)
        return this.fallbackConfirmPackaging(canonicalRef, staffName)
      }

      const res = data as any
      if (!res?.success) {
        return {
          success: false,
          error: res?.error || 'rpc_failed',
          message: res?.message || 'Failed to confirm order packaging',
        }
      }

      const confirmedOrder = res.order as AuthoritativeOrder
      if (confirmedOrder) {
        OrderCache.putOrder(confirmedOrder).catch(() => {})
        OrderSyncManager.broadcastLifecycleUpdate(confirmedOrder).catch(() => {})
      }

      return {
        success: true,
        order: confirmedOrder,
      }
    } catch (err: any) {
      console.error(`[OrderLifecycleService] Exception in confirmOrderPackaging:`, err)
      return this.fallbackConfirmPackaging(canonicalRef, staffName)
    }
  }

  /**
   * 6. Mark Store Pickup Collected
   * Sets delivery_status='Delivered', status='delivered', packaging_status='packaged',
   * delivered_at=now(), and appends customer & staff handover audit note.
   */
  static async markStorePickupCollected(
    orderIdOrRef: string | number,
    collectedBy: string,
    handoverStaff: string,
    collectorPhone?: string
  ): Promise<LifecycleActionResult> {
    const canonicalRef = getCanonicalOrderRef(orderIdOrRef) || String(orderIdOrRef).trim()
    if (!canonicalRef) {
      return { success: false, error: 'invalid_id', message: 'Order reference required' }
    }

    try {
      const { data, error } = await supabase.rpc('mark_store_pickup_collected', {
        p_order_ref: canonicalRef,
        p_collected_by: collectedBy || 'Customer',
        p_handover_staff: handoverStaff || 'Staff',
        p_collector_phone: collectorPhone || '',
      })

      if (error) {
        console.warn(`[OrderLifecycleService] mark_store_pickup_collected RPC error: ${error.message}. Falling back to OrderRepository.`, error)
        return this.fallbackStorePickupCollected(canonicalRef, collectedBy, handoverStaff, collectorPhone)
      }

      const res = data as any
      if (!res?.success) {
        return {
          success: false,
          error: res?.error || 'rpc_failed',
          message: res?.message || 'Failed to mark store pickup collected',
        }
      }

      const confirmedOrder = res.order as AuthoritativeOrder
      if (confirmedOrder) {
        OrderCache.putOrder(confirmedOrder).catch(() => {})
        OrderSyncManager.broadcastLifecycleUpdate(confirmedOrder).catch(() => {})
      }

      return {
        success: true,
        order: confirmedOrder,
        already_delivered: Boolean(res.already_delivered),
      }
    } catch (err: any) {
      console.error(`[OrderLifecycleService] Exception in markStorePickupCollected:`, err)
      return this.fallbackStorePickupCollected(canonicalRef, collectedBy, handoverStaff, collectorPhone)
    }
  }

  /**
   * 7. Assign In-House Rider or Third-Party Courier
   */
  static async assignOrderRider(
    orderIdOrRef: string | number,
    params: {
      riderType: 'internal' | 'third_party'
      riderName: string
      riderId?: number | null
      bookedFee?: number | null
      feeEvidencePath?: string | null
    }
  ): Promise<LifecycleActionResult> {
    const canonicalRef = getCanonicalOrderRef(orderIdOrRef) || String(orderIdOrRef).trim()
    if (!canonicalRef) {
      return { success: false, error: 'invalid_id', message: 'Order reference required' }
    }

    try {
      const { data, error } = await supabase.rpc('assign_order_rider', {
        p_order_ref: canonicalRef,
        p_rider_type: params.riderType,
        p_rider_name: params.riderName,
        p_rider_id: params.riderId ?? null,
        p_booked_fee: params.bookedFee ?? null,
        p_fee_evidence_path: params.feeEvidencePath ?? null,
      })

      if (error) {
        return {
          success: false,
          error: 'rpc_error',
          message: error.message || 'Failed to assign rider in database',
        }
      }

      const res = data as any
      if (!res?.success) {
        return {
          success: false,
          error: res?.error || 'rpc_failed',
          message: res?.message || 'Failed to assign rider in database',
        }
      }

      const confirmedOrder = res.order as AuthoritativeOrder
      if (confirmedOrder) {
        OrderCache.putOrder(confirmedOrder).catch(() => {})
        OrderSyncManager.broadcastLifecycleUpdate(confirmedOrder).catch(() => {})
      }

      return { success: true, order: confirmedOrder }
    } catch (err: any) {
      return {
        success: false,
        error: 'exception',
        message: err?.message || 'Unexpected error assigning rider',
      }
    }
  }

  /**
   * 8. Unassign Rider / Courier
   */
  static async unassignOrderRider(orderIdOrRef: string | number): Promise<LifecycleActionResult> {
    const canonicalRef = getCanonicalOrderRef(orderIdOrRef) || String(orderIdOrRef).trim()
    if (!canonicalRef) {
      return { success: false, error: 'invalid_id', message: 'Order reference required' }
    }

    try {
      const { data, error } = await supabase.rpc('unassign_order_rider', {
        p_order_ref: canonicalRef,
      })

      if (error) {
        return {
          success: false,
          error: 'rpc_error',
          message: error.message || 'Failed to unassign rider in database',
        }
      }

      const res = data as any
      if (!res?.success) {
        return {
          success: false,
          error: res?.error || 'rpc_failed',
          message: res?.message || 'Failed to unassign rider in database',
        }
      }

      const confirmedOrder = res.order as AuthoritativeOrder
      if (confirmedOrder) {
        OrderCache.putOrder(confirmedOrder).catch(() => {})
        OrderSyncManager.broadcastLifecycleUpdate(confirmedOrder).catch(() => {})
      }

      return { success: true, order: confirmedOrder }
    } catch (err: any) {
      return {
        success: false,
        error: 'exception',
        message: err?.message || 'Unexpected error unassigning rider',
      }
    }
  }

  /**
   * 9. Verify Third-Party Courier Fee Audit
   */
  static async verifyThirdPartyFee(
    orderIdOrRef: string | number,
    status: 'approved' | 'flagged' | 'pending',
    note?: string
  ): Promise<LifecycleActionResult> {
    const canonicalRef = getCanonicalOrderRef(orderIdOrRef) || String(orderIdOrRef).trim()
    if (!canonicalRef) {
      return { success: false, error: 'invalid_id', message: 'Order reference required' }
    }

    try {
      const { data, error } = await supabase.rpc('verify_third_party_fee', {
        p_order_ref: canonicalRef,
        p_status: status,
        p_note: note || '',
      })

      if (error) {
        return {
          success: false,
          error: 'rpc_error',
          message: error.message || 'Failed to save fee verification in database',
        }
      }

      const res = data as any
      if (!res?.success) {
        return {
          success: false,
          error: res?.error || 'rpc_failed',
          message: res?.message || 'Failed to save fee verification in database',
        }
      }

      const confirmedOrder = res.order as AuthoritativeOrder
      if (confirmedOrder) {
        OrderCache.putOrder(confirmedOrder).catch(() => {})
        OrderSyncManager.broadcastLifecycleUpdate(confirmedOrder).catch(() => {})
      }

      return { success: true, order: confirmedOrder }
    } catch (err: any) {
      return {
        success: false,
        error: 'exception',
        message: err?.message || 'Unexpected error verifying third-party fee',
      }
    }
  }

  /**
   * 10. Update Whitelisted Ops Packaging / Dispatch Queue Statuses
   */
  static async updateOrderOpsStatus(
    orderIdOrRef: string | number,
    params: {
      packagingStatus?: 'ready_for_fulfillment' | 'in_packaging' | 'packaged' | null
      deliveryStatus?: 'In Packaging Queue' | 'Ready for Dispatch' | 'Rescheduled' | 'Scheduled' | null
      scheduledDeliveryDate?: string | null
      deliveryRescheduledBy?: string | null
      notes?: string | null
    }
  ): Promise<LifecycleActionResult> {
    const canonicalRef = getCanonicalOrderRef(orderIdOrRef) || String(orderIdOrRef).trim()
    if (!canonicalRef) {
      return { success: false, error: 'invalid_id', message: 'Order reference required' }
    }

    try {
      const { data, error } = await supabase.rpc('update_order_ops_status', {
        p_order_ref: canonicalRef,
        p_packaging_status: params.packagingStatus ?? null,
        p_delivery_status: params.deliveryStatus ?? null,
        p_scheduled_delivery_date: params.scheduledDeliveryDate ?? null,
        p_delivery_rescheduled_by: params.deliveryRescheduledBy ?? null,
        p_notes: params.notes ?? null,
      })

      if (error) {
        return {
          success: false,
          error: 'rpc_error',
          message: error.message || 'Failed to update ops status in database',
        }
      }

      const res = data as any
      if (!res?.success) {
        return {
          success: false,
          error: res?.error || 'rpc_failed',
          message: res?.message || 'Failed to update ops status in database',
        }
      }

      const confirmedOrder = res.order as AuthoritativeOrder
      if (confirmedOrder) {
        OrderCache.putOrder(confirmedOrder).catch(() => {})
        OrderSyncManager.broadcastLifecycleUpdate(confirmedOrder).catch(() => {})
      }

      return { success: true, order: confirmedOrder }
    } catch (err: any) {
      return {
        success: false,
        error: 'exception',
        message: err?.message || 'Unexpected error updating ops status',
      }
    }
  }

  /**
   * 11. Transfer Paid-Delivery Order to External Third Party (Customer's Own Rider)
   */
  static async transferToExternalThirdParty(
    orderIdOrRef: string | number,
    transferredBy: string = 'Operations Staff',
    reason?: string
  ): Promise<LifecycleActionResult> {
    const canonicalRef = getCanonicalOrderRef(orderIdOrRef) || String(orderIdOrRef).trim()
    if (!canonicalRef) {
      return { success: false, error: 'invalid_id', message: 'Order reference required' }
    }

    try {
      const { data, error } = await supabase.rpc('transfer_order_to_external_third_party', {
        p_order_ref: canonicalRef,
        p_transferred_by: transferredBy || 'Operations Staff',
        p_reason: reason?.trim() || null,
      })

      if (error) {
        return {
          success: false,
          error: 'rpc_error',
          message: error.message || 'Failed to transfer order to External Third Party',
        }
      }

      const res = data as any
      if (!res?.success) {
        return {
          success: false,
          error: res?.error || 'rpc_failed',
          message: res?.message || 'Failed to transfer order to External Third Party',
        }
      }

      const confirmedOrder = res.order as AuthoritativeOrder
      if (confirmedOrder) {
        OrderCache.putOrder(confirmedOrder).catch(() => {})
        OrderSyncManager.broadcastLifecycleUpdate(confirmedOrder).catch(() => {})
      }

      return { success: true, order: confirmedOrder }
    } catch (err: any) {
      return {
        success: false,
        error: 'exception',
        message: err?.message || 'Unexpected error transferring order to External Third Party',
      }
    }
  }

  /**
   * 12. Complete External Third Party Handover & Payout to Customer's Rider
   */
  static async completeExternalThirdPartyHandover(
    orderIdOrRef: string | number,
    params: {
      riderName: string
      riderPhone: string
      handoverStaff: string
      payoutAmount: number
      payoutMethod: 'cash' | 'bank_transfer' | 'none'
      paidBy?: string
      riderCompany?: string
      payoutRef?: string
      payoutProofPath?: string | null
      notes?: string
    }
  ): Promise<LifecycleActionResult & { payout?: any }> {
    const canonicalRef = getCanonicalOrderRef(orderIdOrRef) || String(orderIdOrRef).trim()
    if (!canonicalRef) {
      return { success: false, error: 'invalid_id', message: 'Order reference required' }
    }

    try {
      const { data, error } = await supabase.rpc('complete_external_third_party_handover', {
        p_order_ref: canonicalRef,
        p_rider_name: params.riderName.trim(),
        p_rider_phone: params.riderPhone.trim(),
        p_handover_staff: params.handoverStaff.trim(),
        p_payout_amount: params.payoutAmount,
        p_payout_method: params.payoutMethod,
        p_paid_by: params.paidBy?.trim() || params.handoverStaff.trim(),
        p_rider_company: params.riderCompany?.trim() || null,
        p_payout_ref: params.payoutRef?.trim() || null,
        p_payout_proof_path: params.payoutProofPath || null,
        p_notes: params.notes?.trim() || null,
      })

      if (error) {
        return {
          success: false,
          error: 'rpc_error',
          message: error.message || 'Failed to complete External Third Party handover & payout',
        }
      }

      const res = data as any
      if (!res?.success) {
        return {
          success: false,
          error: res?.error || 'rpc_failed',
          message: res?.message || 'Failed to complete External Third Party handover & payout',
        }
      }

      const confirmedOrder = res.order as AuthoritativeOrder
      if (confirmedOrder) {
        OrderCache.putOrder(confirmedOrder).catch(() => {})
        OrderSyncManager.broadcastLifecycleUpdate(confirmedOrder).catch(() => {})
      }

      return { success: true, order: confirmedOrder, payout: res.payout }
    } catch (err: any) {
      return {
        success: false,
        error: 'exception',
        message: err?.message || 'Unexpected error completing External Third Party handover',
      }
    }
  }

  /**
   * 13. Revert Uncollected External Third Party Transfer Back to Dispatch Board
   */
  static async revertExternalThirdPartyTransfer(
    orderIdOrRef: string | number,
    revertedBy: string = 'Operations Staff',
    reason?: string
  ): Promise<LifecycleActionResult> {
    const canonicalRef = getCanonicalOrderRef(orderIdOrRef) || String(orderIdOrRef).trim()
    if (!canonicalRef) {
      return { success: false, error: 'invalid_id', message: 'Order reference required' }
    }

    try {
      const { data, error } = await supabase.rpc('revert_external_third_party_transfer', {
        p_order_ref: canonicalRef,
        p_reverted_by: revertedBy || 'Operations Staff',
        p_reason: reason?.trim() || null,
      })

      if (error) {
        return {
          success: false,
          error: 'rpc_error',
          message: error.message || 'Failed to revert External Third Party transfer',
        }
      }

      const res = data as any
      if (!res?.success) {
        return {
          success: false,
          error: res?.error || 'rpc_failed',
          message: res?.message || 'Failed to revert External Third Party transfer',
        }
      }

      const confirmedOrder = res.order as AuthoritativeOrder
      if (confirmedOrder) {
        OrderCache.putOrder(confirmedOrder).catch(() => {})
        OrderSyncManager.broadcastLifecycleUpdate(confirmedOrder).catch(() => {})
      }

      return { success: true, order: confirmedOrder }
    } catch (err: any) {
      return {
        success: false,
        error: 'exception',
        message: err?.message || 'Unexpected error reverting External Third Party transfer',
      }
    }
  }

  /**
   * 14. Convert Delivery Order (Paid or Free) to Store Pickup Counter
   */
  static async convertOrderToStorePickup(
    orderIdOrRef: string | number,
    convertedBy: string = 'Operations Staff',
    reason?: string
  ): Promise<LifecycleActionResult> {
    const canonicalRef = getCanonicalOrderRef(orderIdOrRef) || String(orderIdOrRef).trim()
    if (!canonicalRef) {
      return { success: false, error: 'invalid_id', message: 'Order reference required' }
    }

    const staff = (convertedBy || '').trim() || 'Operations Staff'
    const trimmedReason = reason?.trim() || undefined

    try {
      const { data, error } = await supabase.rpc('convert_order_to_store_pickup', {
        p_order_ref: canonicalRef,
        p_converted_by: staff,
        p_reason: trimmedReason || null,
      })

      if (error) {
        return {
          success: false,
          error: 'rpc_error',
          message: error.message || 'Failed to convert order to Store Pickup',
        }
      }

      const res = data as any
      if (!res?.success) {
        if (res?.error === 'paid_delivery_use_external_third_party') {
          return await this.fallbackConvertPaidOrderToStorePickup(canonicalRef, staff, trimmedReason)
        }
        return {
          success: false,
          error: res?.error || 'rpc_failed',
          message: res?.message || 'Failed to convert order to Store Pickup',
        }
      }

      const confirmedOrder = res.order as AuthoritativeOrder
      if (confirmedOrder) {
        OrderCache.putOrder(confirmedOrder).catch(() => {})
        OrderSyncManager.broadcastLifecycleUpdate(confirmedOrder).catch(() => {})
      }

      return { success: true, order: confirmedOrder }
    } catch (err: any) {
      return {
        success: false,
        error: 'exception',
        message: err?.message || 'Unexpected error converting order to Store Pickup',
      }
    }
  }

  /**
   * 15. Super Admin Only: Historical Backfill Dispatch Across All 3 Modes
   * (internal | third_party | external_third_party) — strictly past/today date.
   */
  static async backfillOrderDispatch(
    orderIdOrRef: string | number,
    params: {
      backfillDate: string
      backfillTime?: string
      dispatchMode: 'internal' | 'third_party' | 'external_third_party'
      markDelivered?: boolean
      actorEmail: string
      actorName?: string
      reason?: string
      riderId?: number | null
      riderName?: string | null
      bookedFee?: number | null
      feeEvidencePath?: string | null
    }
  ): Promise<LifecycleActionResult & { effective_rider_delivery_fee?: number; payout_amount?: number }> {
    const canonicalRef = getCanonicalOrderRef(orderIdOrRef) || String(orderIdOrRef).trim()
    if (!canonicalRef) {
      return { success: false, error: 'invalid_id', message: 'Order reference required' }
    }

    const actorEmail = (params.actorEmail || '').trim().toLowerCase()
    if (!actorEmail) {
      return { success: false, error: 'forbidden', message: 'Only Root Super Admin can backfill dispatch records.' }
    }

    try {
      const { data, error } = await supabase.rpc('backfill_order_dispatch', {
        p_order_ref: canonicalRef,
        p_backfill_date: params.backfillDate,
        p_backfill_time: params.backfillTime?.trim() || '18:00',
        p_dispatch_mode: params.dispatchMode,
        p_mark_delivered: params.dispatchMode === 'external_third_party' ? false : (params.markDelivered ?? true),
        p_actor_email: actorEmail,
        p_actor_name: params.actorName?.trim() || 'Super Admin',
        p_reason: params.reason?.trim() || null,
        p_rider_id: params.riderId ?? null,
        p_rider_name: params.riderName?.trim() || null,
        p_booked_fee: params.bookedFee ?? null,
        p_fee_evidence_path: params.feeEvidencePath || null,
      })

      if (error) {
        return {
          success: false,
          error: 'rpc_error',
          message: error.message || 'Failed to backfill order dispatch',
        }
      }

      const res = data as any
      if (!res?.success) {
        return {
          success: false,
          error: res?.error || 'rpc_failed',
          message: res?.message || 'Failed to backfill order dispatch',
        }
      }

      const confirmedOrder = res.order as AuthoritativeOrder
      if (confirmedOrder) {
        OrderCache.putOrder(confirmedOrder).catch(() => {})
        OrderSyncManager.broadcastLifecycleUpdate(confirmedOrder).catch(() => {})
      }

      return {
        success: true,
        order: confirmedOrder,
        effective_rider_delivery_fee:
          res.effective_rider_delivery_fee !== undefined ? Number(res.effective_rider_delivery_fee) : undefined,
        payout_amount: res.payout_amount !== undefined ? Number(res.payout_amount) : undefined,
      }
    } catch (err: any) {
      return {
        success: false,
        error: 'exception',
        message: err?.message || 'Unexpected error backfilling order dispatch',
      }
    }
  }

  /**
   * 16. Super Admin Only: Historical Backfill for External Third Party Handover & Payout
   */
  static async backfillCompleteExternalThirdPartyHandover(
    orderIdOrRef: string | number,
    params: {
      backfillDate: string
      backfillTime?: string
      actorEmail: string
      riderName: string
      riderPhone: string
      handoverStaff: string
      payoutAmount: number
      payoutMethod: 'cash' | 'bank_transfer' | 'none'
      paidBy?: string
      riderCompany?: string
      payoutRef?: string
      payoutProofPath?: string | null
      notes?: string
    }
  ): Promise<LifecycleActionResult & { payout?: any }> {
    const canonicalRef = getCanonicalOrderRef(orderIdOrRef) || String(orderIdOrRef).trim()
    if (!canonicalRef) {
      return { success: false, error: 'invalid_id', message: 'Order reference required' }
    }

    const actorEmail = (params.actorEmail || '').trim().toLowerCase()
    if (!actorEmail) {
      return { success: false, error: 'forbidden', message: 'Only Root Super Admin can backfill External Third Party handovers.' }
    }

    try {
      const { data, error } = await supabase.rpc('backfill_complete_external_third_party_handover', {
        p_order_ref: canonicalRef,
        p_backfill_date: params.backfillDate,
        p_backfill_time: params.backfillTime?.trim() || '18:00',
        p_actor_email: actorEmail,
        p_rider_name: params.riderName.trim(),
        p_rider_phone: params.riderPhone.trim(),
        p_handover_staff: params.handoverStaff.trim(),
        p_payout_amount: params.payoutAmount,
        p_payout_method: params.payoutMethod,
        p_paid_by: params.paidBy?.trim() || params.handoverStaff.trim(),
        p_rider_company: params.riderCompany?.trim() || null,
        p_payout_ref: params.payoutRef?.trim() || null,
        p_payout_proof_path: params.payoutProofPath || null,
        p_notes: params.notes?.trim() || null,
      })

      if (error) {
        return {
          success: false,
          error: 'rpc_error',
          message: error.message || 'Failed to backfill External Third Party handover & payout',
        }
      }

      const res = data as any
      if (!res?.success) {
        return {
          success: false,
          error: res?.error || 'rpc_failed',
          message: res?.message || 'Failed to backfill External Third Party handover & payout',
        }
      }

      const confirmedOrder = res.order as AuthoritativeOrder
      if (confirmedOrder) {
        OrderCache.putOrder(confirmedOrder).catch(() => {})
        OrderSyncManager.broadcastLifecycleUpdate(confirmedOrder).catch(() => {})
      }

      return {
        success: true,
        order: confirmedOrder,
        payout: res.payout,
      }
    } catch (err: any) {
      return {
        success: false,
        error: 'exception',
        message: err?.message || 'Unexpected error backfilling External Third Party handover & payout',
      }
    }
  }

  /**
   * 17. Super Admin Only: Backfill Assigned Order and Mark as Delivered (Compat Wrapper)
   */
  static async backfillAssignedOrderDelivered(
    orderIdOrRef: string | number,
    params: {
      deliveryDate: string
      deliveryTime?: string
      actorEmail: string
      actorName?: string
      reason?: string
      syncScheduledDate?: boolean
      riderId?: number | null
      riderName?: string | null
      riderType?: 'internal' | 'third_party' | null
    }
  ): Promise<LifecycleActionResult & { effective_rider_delivery_fee?: number }> {
    return OrderLifecycleService.backfillOrderDispatch(orderIdOrRef, {
      backfillDate: params.deliveryDate,
      backfillTime: params.deliveryTime,
      dispatchMode: params.riderType === 'third_party' ? 'third_party' : 'internal',
      markDelivered: true,
      actorEmail: params.actorEmail,
      actorName: params.actorName,
      reason: params.reason,
      riderId: params.riderId,
      riderName: params.riderName,
    })
  }

  // ==========================================
  // Resilient Fallbacks (OrderRepository)
  // ==========================================

  private static async fallbackRiderCollection(canonicalRef: string): Promise<LifecycleActionResult> {
    const nowTime = new Date().toISOString()
    const ok = await OrderRepository.updateOrder(canonicalRef, {
      packaging_status: 'packaged',
      delivery_status: 'In Transit',
      pickup_at: nowTime,
    })
    if (!ok) return { success: false, error: 'fallback_failed', message: 'Could not update order via fallback' }
    const order = await OrderRepository.getOrderById(canonicalRef)
    return { success: true, order: order || undefined }
  }

  private static async fallbackMarkDelivered(canonicalRef: string): Promise<LifecycleActionResult> {
    const nowTime = new Date().toISOString()
    const ok = await OrderRepository.updateOrder(canonicalRef, {
      status: 'delivered',
      packaging_status: 'packaged',
      delivery_status: 'Delivered',
      delivered_at: nowTime,
      pickup_at: nowTime,
    })
    if (!ok) return { success: false, error: 'fallback_failed', message: 'Could not update order via fallback' }
    const order = await OrderRepository.getOrderById(canonicalRef)
    return { success: true, order: order || undefined }
  }

  private static async fallbackAcceptDelivery(canonicalRef: string): Promise<LifecycleActionResult> {
    const nowTime = new Date().toISOString()
    const ok = await OrderRepository.updateOrder(canonicalRef, {
      packaging_status: 'packaged',
      delivery_status: 'In Transit',
      pickup_at: nowTime,
    })
    if (!ok) return { success: false, error: 'fallback_failed', message: 'Could not update order via fallback' }
    const order = await OrderRepository.getOrderById(canonicalRef)
    return { success: true, order: order || undefined }
  }

  private static async fallbackDeclineDelivery(canonicalRef: string, reason: string): Promise<LifecycleActionResult> {
    const ok = await OrderRepository.updateOrder(canonicalRef, {
      delivery_status: 'Ready for Dispatch',
      rider_name: null,
      rider_id: null,
      pickup_at: null,
      notes: reason ? `[Declined: ${reason}]` : undefined,
    })
    if (!ok) return { success: false, error: 'fallback_failed', message: 'Could not update order via fallback' }
    const order = await OrderRepository.getOrderById(canonicalRef)
    return { success: true, order: order || undefined }
  }

  private static async fallbackConfirmPackaging(canonicalRef: string, staffName: string): Promise<LifecycleActionResult> {
    const nowTime = new Date().toISOString()
    const ok = await OrderRepository.updateOrder(canonicalRef, {
      packaging_status: 'packaged',
      packaged_at: nowTime,
      packaged_by: staffName,
    })
    if (!ok) return { success: false, error: 'fallback_failed', message: 'Could not update order via fallback' }
    const order = await OrderRepository.getOrderById(canonicalRef)
    return { success: true, order: order || undefined }
  }

  private static async fallbackStorePickupCollected(
    canonicalRef: string,
    collectedBy: string,
    handoverStaff: string,
    collectorPhone?: string
  ): Promise<LifecycleActionResult> {
    const nowTime = new Date().toISOString()
    const note = `[Store Pickup Collected by: ${collectedBy || 'Customer'}, Handover: ${handoverStaff || 'Staff'}${collectorPhone ? `, Phone: ${collectorPhone}` : ''}]`
    const ok = await OrderRepository.updateOrder(canonicalRef, {
      status: 'delivered',
      delivery_status: 'Delivered',
      packaging_status: 'packaged',
      delivered_at: nowTime,
      pickup_at: nowTime,
      notes: note,
    })
    if (!ok) return { success: false, error: 'fallback_failed', message: 'Could not update order via fallback' }
    const order = await OrderRepository.getOrderById(canonicalRef)
    return { success: true, order: order || undefined }
  }

  private static async fallbackConvertPaidOrderToStorePickup(
    canonicalRef: string,
    convertedBy: string,
    reason?: string
  ): Promise<LifecycleActionResult> {
    const existing = await OrderRepository.getOrderById(canonicalRef)
    if (!existing) {
      return { success: false, error: 'not_found', message: `Order ${canonicalRef} not found` }
    }

    const st = (existing.status || '').toLowerCase()
    const dst = (existing.delivery_status || '').toLowerCase()
    if (['delivered', 'cancelled', 'refunded'].includes(st) || dst === 'delivered') {
      return {
        success: false,
        error: 'invalid_order_status',
        message: 'Delivered, cancelled, or refunded orders cannot be transferred to Store Pickup',
      }
    }

    if (
      (existing.delivery_zone || '').toLowerCase() === 'store pickup' ||
      ['ready for pickup', 'ready_for_pickup', 'collected'].includes(dst)
    ) {
      return {
        success: false,
        error: 'already_store_pickup',
        message: `Order ${existing.id} is already a Store Pickup order`,
      }
    }

    if ((existing.external_rider_payout_status || '').toLowerCase() === 'paid') {
      return {
        success: false,
        error: 'already_paid_out',
        message: `Order ${existing.id} has already been paid out to an external rider`,
      }
    }

    const pkg = (existing.packaging_status || '').toLowerCase()
    const nextDeliveryStatus =
      pkg === 'packaged' || pkg === 'dispatched' ? 'Ready for Pickup' : 'In Packaging Queue'

    const paidFee = Number(existing.delivery_fee || 0)
    const auditNote =
      `[Transferred to Store Pickup by ${convertedBy} — original zone: ${existing.delivery_zone?.trim() || 'N/A'}` +
      (paidFee > 0 ? `, original paid delivery fee: ₦${paidFee}` : '') +
      `, address: ${existing.delivery_address?.trim() || 'N/A'}` +
      (reason ? `, reason: ${reason}` : '') +
      ']'
    const combinedNotes = [existing.notes?.trim(), auditNote].filter(Boolean).join(' ')

    const ok = await OrderRepository.updateOrder(existing.id, {
      delivery_zone: 'Store Pickup',
      delivery_address: 'Store Pickup Counter',
      base_delivery_fee: 0,
      delivery_fee: 0,
      rider_type: 'internal',
      rider_name: null,
      rider_id: null,
      third_party_provider: null,
      booked_fee: null,
      fee_verify_status: 'none',
      pickup_at: null,
      external_rider_status: null,
      external_rider_transferred_at: null,
      external_rider_transferred_by: null,
      external_rider_transfer_reason: null,
      external_rider_name: null,
      external_rider_phone: null,
      external_rider_company: null,
      external_rider_handover_staff: null,
      external_rider_collected_at: null,
      external_rider_payout_amount: 0,
      external_rider_payout_method: null,
      external_rider_payout_status: null,
      external_rider_payout_ref: null,
      external_rider_payout_proof_path: null,
      external_rider_paid_at: null,
      external_rider_paid_by: null,
      delivery_status: nextDeliveryStatus,
      notes: combinedNotes,
    })

    if (!ok) {
      return {
        success: false,
        error: 'fallback_failed',
        message: 'Could not transfer paid order to Store Pickup via fallback',
      }
    }

    const confirmedOrder = await OrderRepository.getOrderById(existing.id)
    if (confirmedOrder) {
      OrderCache.putOrder(confirmedOrder).catch(() => {})
      OrderSyncManager.broadcastLifecycleUpdate(confirmedOrder).catch(() => {})
    }

    return { success: true, order: confirmedOrder || undefined }
  }
}

