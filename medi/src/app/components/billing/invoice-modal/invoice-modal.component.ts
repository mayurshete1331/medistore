import { Component, EventEmitter, Input, Output, inject, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Invoice } from '../../../core/models/bill.model';
import { AuthService } from '../../../core/services/auth.service';

@Component({
    selector: 'app-invoice-modal',
    imports: [CommonModule],
    templateUrl: './invoice-modal.component.html',
    styleUrls: ['./invoice-modal.component.scss']
})
export class InvoiceModalComponent {
  authService = inject(AuthService);

  @Input({ required: true }) invoice!: Invoice;
  @Output() closed = new EventEmitter<void>();

  currentUser = this.authService.currentUser;
  selectedStore = this.authService.selectedStore;

  storeName = computed(() => {
    return this.currentUser()?.storeName || this.selectedStore()?.name || 'MEDICARE PHARMACY & SUPERSTORE';
  });

  storeAddress = computed(() => {
    return this.currentUser()?.storeAddress || this.selectedStore()?.address || 'Shop 4 & 5, Health Ave, Medical Sq, Mumbai - 400012';
  });

  storeDlNumber = computed(() => {
    return this.currentUser()?.storeDlNumber || this.selectedStore()?.dlNumber || '20B/10928, 21B/10929';
  });

  storeGstin = computed(() => {
    return this.currentUser()?.storeGstin || this.selectedStore()?.gstin || '27AABCM1122D1Z9';
  });

  storePhone = computed(() => {
    return this.currentUser()?.phone || this.selectedStore()?.phone || '+91 98765 43210';
  });

  printFormat = signal<'A4' | 'THERMAL_80MM'>('A4');

  setFormat(fmt: 'A4' | 'THERMAL_80MM'): void {
    this.printFormat.set(fmt);
  }

  printInvoice(): void {
    window.print();
  }

  shareOnWhatsApp(): void {
    if (!this.invoice) return;

    const inv = this.invoice;
    const rawDigits = (inv.customer?.phone || '').replace(/\D/g, '');
    let targetPhone = '';
    if (rawDigits.length === 10) {
      targetPhone = `91${rawDigits}`;
    } else if (rawDigits.length >= 10) {
      targetPhone = rawDigits;
    }

    const dateStr = inv.timestamp
      ? new Date(inv.timestamp).toLocaleString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit'
        })
      : '';

    const itemLines = (inv.items || []).map((item, idx) => {
      const unitLabel = item.saleType === 'FULL_PACK' ? 'Pack' : 'Loose';
      const brand = item.medicine?.brandName || 'Item';
      const freeTxt = item.freeQuantity && item.freeQuantity > 0 ? `+${item.freeQuantity}Free` : '';
      return `${idx + 1}. ${brand} (${unitLabel}) x${item.quantity}${freeTxt} = ₹${Number(item.total || 0).toFixed(2)}`;
    });

    const lines = [
      `*${this.storeName()}*`,
      `Tax Invoice: #${inv.invoiceNumber}`,
      dateStr ? `Date: ${dateStr}` : '',
      `Customer: ${inv.customer?.name || 'Walk-in Customer'}`,
      '--------------------------------',
      ...itemLines,
      '--------------------------------',
      `Subtotal: ₹${Number(inv.subtotal || 0).toFixed(2)}`,
      inv.totalDiscount > 0 ? `Discount: -₹${Number(inv.totalDiscount).toFixed(2)}` : '',
      `GST: ₹${Number(inv.totalTax || 0).toFixed(2)}`,
      `*Grand Total: ₹${Number(inv.grandTotal || 0).toFixed(2)}*`,
      `Payment: ${inv.paymentMode} (${inv.paymentStatus})`,
      '',
      'Thank you! Get well soon.'
    ].filter(line => line !== '');

    const text = encodeURIComponent(lines.join('\n'));
    const url = targetPhone
      ? `https://wa.me/${targetPhone}?text=${text}`
      : `https://wa.me/?text=${text}`;

    window.open(url, '_blank', 'noopener,noreferrer');
  }

  get totalQuantity(): number {
    return this.invoice?.items?.reduce((sum, item) => sum + item.quantity, 0) || 0;
  }
}
