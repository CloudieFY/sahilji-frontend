import { useMemo, useRef, useState, useEffect } from "react";
import { z } from "zod";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { Plus, Calendar, Trash2, IndianRupee, PlusCircle, Loader2, Ban, Pencil, Check, X } from "lucide-react";
import { useStore } from "@/data/store";
import { formatCurrencyINR, getBillRepresentative } from "@/lib/utils";
import { printInvoiceHtml } from "@/lib/invoiceTemplate";

import type { Rental, RentalStatus } from "@/data/mock";
import { AddPieceDialog } from "./AddPieceDialog";
import { CancelOrderDialog } from "./CancelOrderDialog";

const schema = z
  .object({
    billNo: z.string().trim().max(40).optional().or(z.literal("")),
    address: z.string().trim().max(200).optional().or(z.literal("")),
    deliveryDate: z.string().min(1),
    deliveryTime: z.string().min(1, "Delivery time required"),
    deliveryTimePeriod: z.enum(["Morning", "Afternoon", "Evening", "Night", ""]).optional().or(z.literal("")),
    startDate: z.string().min(1),
    endDate: z.string().min(1),
    endTime: z.string().min(1, "Return time required"),
    endTimePeriod: z.enum(["Morning", "Afternoon", "Evening", "Night", ""]).optional().or(z.literal("")),
    rate: z.coerce.number().min(0),
    quantity: z.coerce.number().int().min(1),
    lostQuantity: z.coerce.number().int().min(0).optional(),
    payments: z.array(z.object({ amount: z.number(), date: z.string() })).optional(),
    discount: z.coerce.number().min(0),
    securityAmount: z.coerce.number().min(0),
    securityReturned: z.boolean().optional(),
    remarkCompleted: z.boolean().optional(),
    remarkConfirmedBy: z.string().optional(),
    drycleanCompleted: z.boolean().optional(),
    drycleanCompletedBy: z.string().optional(),
    drycleanAdminConfirmed: z.boolean().optional(),
    drycleanAdminConfirmedBy: z.string().optional(),
    remark: z.string().trim().max(300).optional(),
    signature: z.string().optional(),
    status: z.enum(["active", "upcoming", "returned", "overdue", "cancelled"]),
    ownerNumber: z.string().optional(),
    instaId: z.string().optional(),
    billMakingDate: z.string().optional(),
    confirmationChecked: z.boolean().optional(),
    securityRefundNote: z.string().optional(),
    securityRefundDeduction: z.coerce.number().min(0).optional(),
  })
  .refine((d) => {
    const start = d.startDate?.slice(0, 10);
    const end = d.endDate?.slice(0, 10);

    if (!start || !end) return true;

    return end >= start;
  }, {
    message: "End date must be after start date",
    path: ["endDate"],
  });

function today() {
  return new Date().toISOString().slice(0, 10);
}

function formatDate(dateStr: string) {
  if (!dateStr) return "";
  const parts = dateStr.split("T")[0].split("-");
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

// DateInput: shows dd/mm/yyyy to the user but stores yyyy-mm-dd internally
function DateInput({
  value,
  onChange,
  id,
}: {
  value: string;
  onChange: (val: string) => void;
  id?: string;
}) {
  const [display, setDisplay] = useState(value ? formatDate(value) : "");
  const hiddenRef = useRef<HTMLInputElement>(null);

  // sync display when value changes externally
  useEffect(() => {
    setDisplay(value ? formatDate(value) : "");
  }, [value]);

  function handleChange(raw: string) {
    // Allow typing with auto-slash insertion
    let v = raw.replace(/[^0-9/]/g, "");
    // auto-insert slashes
    if (v.length === 2 && display.length === 1) v = v + "/";
    if (v.length === 5 && display.length === 4) v = v + "/";
    if (v.length > 10) v = v.slice(0, 10);
    setDisplay(v);

    // parse to yyyy-mm-dd when complete
    if (v.length === 10) {
      const parts = v.split("/");
      if (parts.length === 3) {
        const [dd, mm, yyyy] = parts;
        const iso = `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
        if (!isNaN(new Date(iso).getTime())) {
          onChange(iso);
        }
      }
    }
  }

  function openPicker() {
    try {
      hiddenRef.current?.showPicker();
    } catch {
      hiddenRef.current?.click();
    }
  }

  return (
    <div className="relative flex items-center">
      {/* Text input showing dd/mm/yyyy */}
      <input
        id={id}
        type="text"
        inputMode="numeric"
        placeholder="dd/mm/yyyy"
        value={display}
        onChange={(e) => handleChange(e.target.value)}
        maxLength={10}
        className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 pr-10 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
      />
      {/* Hidden native date input - triggered by calendar icon */}
      <input
        ref={hiddenRef}
        type="date"
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
        tabIndex={-1}
        className="absolute right-0 opacity-0 w-0 h-0 pointer-events-none"
        aria-hidden="true"
      />
      {/* Calendar icon opens native date picker */}
      <button
        type="button"
        onClick={openPicker}
        className="absolute right-2.5 text-muted-foreground hover:text-foreground transition-colors"
        tabIndex={-1}
        aria-label="Open date picker"
      >
        <Calendar className="h-4 w-4" />
      </button>
    </div>
  );
}

function daysBetween(start: string, end: string) {
  if (!start || !end) return 0;
  const s = new Date(start).getTime();
  const e = new Date(end).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 0;
  return Math.max(1, Math.round((e - s) / 86400000));
}

function getRentalAmount(rental: Rental, itemPriceFallback = 0) {
  const savedRate = Number((rental as any).rate);
  if (Number.isFinite(savedRate) && savedRate > 0) return savedRate;

  const savedTotal = Number(rental.total);
  const savedDiscount = Number(rental.discount);
  if (Number.isFinite(savedTotal) && savedTotal > 0) {
    return savedTotal + (Number.isFinite(savedDiscount) ? savedDiscount : 0);
  }

  return itemPriceFallback;
}

function isSafaItem(item: any) {
  const text = [item?.name, item?.category, item?.subcategory].filter(Boolean).join(" ").toLowerCase();
  return text.includes("safa");
}

function getTimePeriod(timeStr: string) {
  if (!timeStr) return "";
  const hour = parseInt(timeStr.split(":")[0], 10);
  if (isNaN(hour)) return "";
  if (hour >= 6 && hour < 12) return "Morning";
  if (hour >= 12 && hour < 17) return "Afternoon";
  if (hour >= 17 && hour < 21) return "Evening";
  return "Night";
}

const DEFAULT_POLICIES = `1. Please return the rented piece on or before the due date to avoid penalty charges.\n2. Any damage, burns, or alterations to the piece will incur additional fees.\n3. Booking advance is strictly non-refundable.\n4. Original ID proof must be deposited at the time of pickup.\n\n1. कृपया पेनल्टी शुल्क से बचने के लिए किराए पर ली गई ड्रेस को नियत तारीख पर या उससे पहले वापस करें।\n2. ड्रेस में किसी भी प्रकार का नुकसान, जलने या बदलाव होने पर अतिरिक्त शुल्क लिया जाएगा।\n3. बुकिंग एडवांस वापस नहीं किया जाएगा।\n4. पिकअप के समय मूल आईडी प्रूफ जमा करना अनिवार्य है।`;
function getPoliciesHtml() {
  const policies = typeof window !== "undefined" ? localStorage.getItem("rental_policies") ?? DEFAULT_POLICIES : DEFAULT_POLICIES;
  return policies.replace(/\n/g, "<br/>");
}

export function EditRentalDialog({
  rental,
  onUpdated,
  trigger,
  disabled,
  open: controlledOpen,
  onOpenChange,
}: {
  rental: Rental;
  onUpdated?: (updated: Rental) => void;
  trigger?: React.ReactNode;
  disabled?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const { items, getItem, getCustomer, updateRental, updateItem, rentals, deleteRental, addRental } = useStore();

  const rentalItem = useMemo(() => getItem(rental.itemId), [getItem, rental.itemId]);
  const customer = useMemo(() => getCustomer(rental.customerId), [getCustomer, rental.customerId]);

  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = (next: boolean) => {
    if (isControlled) onOpenChange?.(next);
    else setInternalOpen(next);
  };
  const [loading, setLoading] = useState(false);
  const [showInvoice, setShowInvoice] = useState(false);
  const [itemEditors, setItemEditors] = useState<Record<string, any>>({});
  const [quickPayAmount, setQuickPayAmount] = useState("");
  const [collectingPayment, setCollectingPayment] = useState(false);
  const quickPayInputRef = useRef<HTMLInputElement>(null);
  const [editingPaymentIdx, setEditingPaymentIdx] = useState<number | null>(null);
  const [editPaymentAmount, setEditPaymentAmount] = useState<string>("");
  const [editPaymentDate, setEditPaymentDate] = useState<string>("");
  const [updatingPayment, setUpdatingPayment] = useState(false);

  const [addInventoryOpen, setAddInventoryOpen] = useState(false);
  const [pendingPieces, setPendingPieces] = useState<Array<{
    tempId: string;
    itemId: string;
    itemNo: string;
    rate: number;
    quantity: number;
    deliveryDate: string;
    deliveryTime: string;
    deliveryTimePeriod: string;
    endDate: string;
    endTime: string;
    endTimePeriod: string;
    remark: string;
  }>>([]);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [selectedCancelPiece, setSelectedCancelPiece] = useState<Rental | null>(null);

  // Find the main rental that holds bill-level info (discount, security, payments).
  // Uses getBillRepresentative so this always agrees with the backend's own
  // representative selection (rentalController.updateRental) and with every other
  // page (DeliveriesPage) that reads or writes bill-level money.
  const mainBillRental = useMemo(() => {
    if (!open || !rental.billNo) return rental;
    const related = rentals.filter(r => r.billNo === rental.billNo);
    return getBillRepresentative(related) ?? rental;
  }, [open, rentals, rental]);

  const createFormState = (entry: Rental, payments?: Array<{ amount: number; date: string }>) => {
    const entryItem = getItem(entry.itemId);
    return {
      billNo: entry.billNo ?? "",
      address: entry.address ?? "",
      deliveryDate: entry.deliveryDate ? entry.deliveryDate.slice(0, 10) : today(),
      deliveryTime: (entry as any).deliveryTime || "10:00",
      deliveryTimePeriod: (entry as any).deliveryTimePeriod || "Morning",
      startDate: entry.startDate ? entry.startDate.slice(0, 10) : today(),
      endDate: (() => {
        const start = entry.startDate ? entry.startDate.slice(0, 10) : today();
        const end = entry.endDate ? entry.endDate.slice(0, 10) : start;
        return end >= start ? end : start;
      })(),
      endTime: (entry as any).endTime || "10:00",
      endTimePeriod: (entry as any).endTimePeriod || "Morning",
      rate: getRentalAmount(
        entry,
        entryItem ? entryItem.pricePerDay * daysBetween(entry.startDate || today(), entry.endDate || today()) : 0,
      ),
      quantity: (entry as any).quantity ?? 1,
      lostQuantity: (entry as any).lostQuantity ?? 0,
      payments: payments ?? (entry as any).payments ?? [],
      discount: entry.discount ?? 0,
      securityAmount: entry.securityAmount ?? 0,
      securityReturned: Boolean((entry as any).securityReturned),
      remarkCompleted: Boolean((entry as any).remarkCompleted),
      remarkConfirmedBy: (entry as any).remarkConfirmedBy ?? "",
      drycleanCompleted: Boolean((entry as any).drycleanCompleted),
      drycleanCompletedBy: (entry as any).drycleanCompletedBy ?? "",
      drycleanAdminConfirmed: Boolean((entry as any).drycleanAdminConfirmed),
      drycleanAdminConfirmedBy: (entry as any).drycleanAdminConfirmedBy ?? "",
      remark: entry.remark ?? "",
      signature: (entry.signature as string | undefined) ?? "",
      status: (entry.status ?? "upcoming") as RentalStatus,
      ownerNumber: (entry as any).ownerNumber ?? "",
      instaId: (entry as any).instaId ?? "",
      billMakingDate: (entry as any).billMakingDate ? String((entry as any).billMakingDate).slice(0, 10) : today(),
      confirmationChecked: Boolean((entry as any).confirmationChecked),
      securityRefundNote: (entry as any).securityRefundNote ?? "",
      securityRefundDeduction: 0,
    };
  };

  const [form, setForm] = useState(() => createFormState(rental));

  const [billNoLoading, setBillNoLoading] = useState(false);
  const [securityRefundInput, setSecurityRefundInput] = useState<string>("");

  const relatedRentals = useMemo(() => {
    if (!open) return [rental];
    if (rental.billNo) {
      return rentals.filter((r) => r.billNo === rental.billNo);
    }
    return [rental];
  }, [open, rentals, rental]);

  const billPayments = useMemo(() => {
    // Consolidate all payments from all pieces in the bill into one array. Payments
    // are always written to a single representative piece (getBillRepresentative),
    // so no dedup is needed here — and deduping by "date-amount" was actively wrong:
    // two genuinely separate payments (e.g. ₹500 collected at one item's delivery
    // and ₹500 collected at another item's return, same day) share that key and one
    // would get silently dropped, understating "Amount Paid" in the Bill Summary.
    return relatedRentals.flatMap((r: Rental) => r.payments || []);
  }, [relatedRentals]);

  // The single representative piece that holds bill-level money (payments, advance,
  // security, discount). It MUST be the same piece the form is populated from
  // (mainBillRental) and the same piece the backend treats as the bill rep,
  // otherwise payments get written to the wrong piece on save.
  const billRental = mainBillRental;

  async function ensureBillNo(): Promise<string> {
    console.log('[EditRentalDialog] ensureBillNo called.');
    const existing = form.billNo?.trim();
    if (existing) return existing;
    setBillNoLoading(true);

    // Find highest bill number and strictly increment
    const existingNos = rentals
      .map((r) => r.billNo)
      .filter(Boolean)
      .map((b) => {
        const match = String(b).match(/BILL-(\d+)/i);
        return match ? parseInt(match[1], 10) : 0;
      })
      .filter((n) => n > 0);

    const maxNo = existingNos.length > 0 ? Math.max(...existingNos) : 0;
    const nextSeq = maxNo + 1;

    const newBillNo = `BILL-${String(nextSeq).padStart(4, "0")}`;
    console.log('[EditRentalDialog] Generated new bill number:', newBillNo);
    setForm((c) => ({ ...c, billNo: newBillNo }));
    setBillNoLoading(false);
    return newBillNo;
  }

  useEffect(() => {
    if (open && !form.billNo) {
      ensureBillNo();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const createItemEditorState = (entry: Rental) => {
    const entryItem = getItem(entry.itemId);
    const entryRate = getRentalAmount(
      entry,
      entryItem ? entryItem.pricePerDay * daysBetween(entry.startDate || today(), entry.endDate || today()) : 0,
    );
    return {
      itemId: entry.itemId ?? "",
      itemNo: entry.itemNo || entryItem?.customId || entry.itemId || "",
      billNo: entry.billNo ?? "",
      address: entry.address ?? "",
      deliveryDate: entry.deliveryDate ? entry.deliveryDate.slice(0, 10) : today(),
      deliveryTime: (entry as any).deliveryTime || "10:00",
      deliveryTimePeriod: (entry as any).deliveryTimePeriod || "Morning",
      startDate: entry.startDate ? entry.startDate.slice(0, 10) : today(),
      endDate: (() => {
        const start = entry.startDate ? entry.startDate.slice(0, 10) : today();
        const end = entry.endDate ? entry.endDate.slice(0, 10) : start;
        return end >= start ? end : start;
      })(),
      endTime: (entry as any).endTime || "10:00",
      endTimePeriod: (entry as any).endTimePeriod || "Morning",
      rate: entryRate,
      quantity: (entry as any).quantity ?? 1,
      lostQuantity: (entry as any).lostQuantity ?? 0,
      payments: (entry as any).payments ?? (entry.advance ? [{ amount: entry.advance, date: ((entry as any).createdAt || entry.startDate).slice(0, 10) }] : []),
      discount: entry.discount ?? 0,
      securityAmount: entry.securityAmount ?? 0,
      securityReturned: Boolean((entry as any).securityReturned),
      remarkCompleted: Boolean((entry as any).remarkCompleted),
      remarkConfirmedBy: (entry as any).remarkConfirmedBy ?? "",
      drycleanCompleted: Boolean((entry as any).drycleanCompleted),
      drycleanCompletedBy: (entry as any).drycleanCompletedBy ?? "",
      drycleanAdminConfirmed: Boolean((entry as any).drycleanAdminConfirmed),
      drycleanAdminConfirmedBy: (entry as any).drycleanAdminConfirmedBy ?? "",
      remark: entry.remark ?? "",
      signature: (entry.signature as string | undefined) ?? "",
      status: (entry.status ?? "upcoming") as RentalStatus,
      ownerNumber: (entry as any).ownerNumber ?? "",
      instaId: (entry as any).instaId ?? "",
      billMakingDate: (entry as any).billMakingDate ? String((entry as any).billMakingDate).slice(0, 10) : today(),
      confirmationChecked: Boolean((entry as any).confirmationChecked),
    };
  };

  useEffect(() => {
    if (!open) {
      setPendingPieces([]);
      return;
    }
    setForm(createFormState(mainBillRental, billPayments));
    const nextEditors = Object.fromEntries(
      relatedRentals.map((entry) => [entry.id, createItemEditorState(entry)]),
    );
    setItemEditors(nextEditors);
  }, [open, relatedRentals, getItem, mainBillRental, billPayments]);

  const addPendingPiece = () => {
    const defaultStart = form.deliveryDate || today();
    const defaultEnd = form.endDate && form.endDate >= defaultStart ? form.endDate : defaultStart;
    setPendingPieces((prev) => [
      ...prev,
      {
        tempId: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        itemId: "",
        itemNo: "",
        rate: 0,
        quantity: 1,
        deliveryDate: defaultStart,
        deliveryTime: form.deliveryTime || "10:00",
        deliveryTimePeriod: form.deliveryTimePeriod || "Morning",
        endDate: defaultEnd,
        endTime: form.endTime || "10:00",
        endTimePeriod: form.endTimePeriod || "Morning",
        remark: "",
      },
    ]);
  };

  const updatePendingPiece = (tempId: string, patch: Partial<(typeof pendingPieces)[number]>) => {
    setPendingPieces((prev) => prev.map((p) => (p.tempId === tempId ? { ...p, ...patch } : p)));
  };

  const removePendingPiece = (tempId: string) => {
    setPendingPieces((prev) => prev.filter((p) => p.tempId !== tempId));
  };

  const isSafaRental = isSafaItem(rentalItem);
const rentalQuantity = isSafaRental ? Math.max(1, Number(form.quantity) || 1) : 1;
  const totalPaid = (form.payments || []).reduce((acc: number, p: { amount: number }) => acc + (p.amount || 0), 0);

  const updateItemEditor = (entryId: string, patch: Partial<any>) => {
    setItemEditors((current) => ({
      ...current,
      [entryId]: {
        ...(current[entryId] || {}),
        ...patch,
      },
    }));
  };

  const computedPieces = useMemo(() => {
    if (!open) {
      return {
        pieces: [],
        aggSubtotal: 0,
        aggCancellationCharges: 0,
        aggPaid: 0,
        aggSecurity: 0,
        aggDiscount: 0,
        aggSecurityRefundDue: 0,
        aggTotal: 0,
        aggFinalDue: 0,
      };
    }
    let aggSubtotalLocal = 0;
    let aggPenaltyLocal = 0;
    let aggCancellationChargesLocal = 0;

    const pieces = relatedRentals.map((r) => {
      const editor = itemEditors[r.id] || createItemEditorState(r);
      const rItem = getItem(r.itemId);
      const isCancelled = editor.status === "cancelled" || r.status === "cancelled";
      const rStartDate = editor.startDate;
      const rEndDate = editor.endDate;
      const rDeliveryDate = editor.deliveryDate;
      const rDeliveryTime = editor.deliveryTime;
      const rDeliveryTimePeriod = editor.deliveryTimePeriod;
      const rEndTime = editor.endTime;
      const rEndTimePeriod = editor.endTimePeriod;
      const rQuantity = isSafaItem(rItem) ? Math.max(1, Number(editor.quantity) || 1) : 1;
      const rLostQuantity = Number(editor.lostQuantity) || 0;
      const d = daysBetween(rStartDate, rEndDate);
      const rRate = Number(editor.rate) || getRentalAmount(r, rItem ? rItem.pricePerDay * daysBetween(rStartDate, rEndDate) : 0);
      const rSubtotal = isCancelled ? 0 : rRate * rQuantity;
      const rCancelCharge = isCancelled ? (Number((r as any).cancellationCharge) || 0) : 0;

      aggSubtotalLocal += rSubtotal;
      aggPenaltyLocal += Number(r.penalty) || 0;
      aggCancellationChargesLocal += rCancelCharge;

      return {
        r,
        rItem,
        isCurrent: false,
        isCancelled,
        rCancelCharge,
        rStartDate,
        rEndDate,
        rDeliveryDate,
        rDeliveryTime,
        rDeliveryTimePeriod,
        rEndTime,
        rEndTimePeriod,
        d,
        rRate,
        rSubtotal,
        rQuantity,
        rLostQuantity,
      };
    });

    for (const p of pendingPieces) {
      const pItem = p.itemId ? getItem(p.itemId) : undefined;
      const pQty = isSafaItem(pItem) ? Math.max(1, Number(p.quantity) || 1) : 1;
      const pRate = Number(p.rate) || 0;
      aggSubtotalLocal += pRate * pQty;
    }

    // Use bill-level discount and security from the main form, just like in NewRentalDialog
    const aggDiscountLocal = Number(form.discount) || 0;
    const aggSecurityLocal = Number(form.securityAmount) || 0;

    // The form.payments array is the single source of truth for what is currently being edited.
    const aggPaidLocal = (form.payments || []).reduce((acc: number, p: { amount: number }) => acc + (Number(p.amount) || 0), 0);

    // Total Bill is derived from active subtotal + any cancellation charges on cancelled pieces - discount + security + penalty
    const aggTotalLocal = aggSubtotalLocal + aggCancellationChargesLocal - aggDiscountLocal + aggSecurityLocal + aggPenaltyLocal;
    const aggFinalDueLocal = Math.max(0, aggTotalLocal - aggPaidLocal);
    const aggSecurityRefundDueLocal = form.status === "returned" && form.securityReturned ? 0 : aggSecurityLocal;

    return {
      pieces,
      aggSubtotal: aggSubtotalLocal,
      aggCancellationCharges: aggCancellationChargesLocal,
      aggPaid: aggPaidLocal,
      aggSecurity: aggSecurityLocal,
      aggDiscount: aggDiscountLocal,
      aggSecurityRefundDue: aggSecurityRefundDueLocal,
      aggTotal: aggTotalLocal,
      aggFinalDue: aggFinalDueLocal,
    };
  }, [open, relatedRentals, pendingPieces, getItem, itemEditors, form.discount, form.securityAmount, form.payments, form.status, form.securityReturned]);

  const piecesData = computedPieces.pieces;
  const aggSubtotal = computedPieces.aggSubtotal;
  const aggCancellationCharges = computedPieces.aggCancellationCharges;
  const aggPaid = computedPieces.aggPaid;
  const aggDiscount = computedPieces.aggDiscount;
  const aggSecurity = computedPieces.aggSecurity;
  const aggSecurityRefundDue = computedPieces.aggSecurityRefundDue;
  const aggTotal = computedPieces.aggTotal;
  const aggFinalDue = computedPieces.aggFinalDue;

  useEffect(() => {
    if (open) {
      setSecurityRefundInput(String(Math.max(0, aggSecurity - (form.securityRefundDeduction || 0))));
    }
  }, [open, aggSecurity]);

  const refundInputNumber = parseFloat(securityRefundInput);
  const isRefundOverMax = !isNaN(refundInputNumber) && refundInputNumber > aggSecurity;
  const isRefundNegative = !isNaN(refundInputNumber) && refundInputNumber < 0;

  const noteTrimmed = (form.securityRefundNote || "").trim();
  const noteNum = parseFloat(noteTrimmed);
  const isNoteNumericOverMax = !isNaN(noteNum) && /^\d+$/.test(noteTrimmed) && noteNum > aggSecurity;

  const isRefundInvalid =
    isRefundOverMax ||
    isRefundNegative ||
    isNoteNumericOverMax ||
    (securityRefundInput.trim() !== "" && isNaN(refundInputNumber));


  function renderThermalBody() {
    let invoiceTitle = "INVOICE";
    if (form.status === "upcoming") invoiceTitle = "BOOKING INVOICE";
    else if (form.status === "active") invoiceTitle = "DELIVERY INVOICE";
    else if (form.status === "returned") invoiceTitle = "FINAL INVOICE";
    else if (form.status === "overdue") invoiceTitle = "OVERDUE FINAL BILL";
    else if (form.status === "cancelled") invoiceTitle = "CANCELLATION INVOICE";

    const thermalPiecesHtml = piecesData.map(({ r, rItem, isCancelled, rCancelCharge, rDeliveryDate, rEndDate, rDeliveryTime, rDeliveryTimePeriod, rEndTime, rEndTimePeriod, rRate, rQuantity, rLostQuantity }) => `
      ${rItem?.image ? `<div style="text-align: center; margin-bottom: 6px;"><img src="${rItem.image}" style="max-height: 80px; max-width: 100%; border-radius: 4px; object-fit: cover;" /></div>` : ""}
      <div class="thermal-item-name">${rItem?.name || "Unknown item"} ${isCancelled ? `<span style="color: #e11d48; font-size: 10px;">[CANCELLED]</span>` : ""}</div>
      <div class="thermal-row"><span>Item No</span><span>${r.itemNo || r.itemId}</span></div>
      ${isCancelled ? `
        <div class="thermal-row" style="color: #e11d48;"><span>Piece Status</span><span>CANCELLED</span></div>
        ${rCancelCharge > 0 ? `<div class="thermal-row" style="color: #e11d48;"><span>Cancellation Fee</span><span>${formatCurrencyINR(rCancelCharge)}</span></div>` : ""}
      ` : `
        <div class="thermal-row"><span>Dates</span><span>Del: ${formatDate(rDeliveryDate.slice(0, 10))}${rDeliveryTime ? ` ${rDeliveryTime}` : ""}${rDeliveryTimePeriod ? ` (${rDeliveryTimePeriod})` : ""} | Return: ${formatDate(rEndDate.slice(0, 10))}${rEndTime ? ` ${rEndTime}` : ""}${rEndTimePeriod ? ` (${rEndTimePeriod})` : ""}</span></div>
        <div class="thermal-row"><span>Qty / Rate</span><span>${rQuantity} x ${formatCurrencyINR(rRate)}</span></div>
      `}
      ${rLostQuantity > 0 ? `<div class="thermal-row"><span>Lost Safa</span><span>${rLostQuantity}</span></div>` : ""}
      <div class="thermal-divider"></div>
    `).join("");

    return `
      <div class="thermal">
        <div style="text-align: center; font-size: 11px; font-weight: bold; margin-bottom: 6px;">
          <div style="margin-bottom: 2px;">॥ श्री आशापुरा माताय नमः॥</div>
          <div>॥ श्री आदिनाथाय नमः ॥</div>
        </div>
        <div style="text-align: center; margin-bottom: 6px;">
          <h2 style="margin: 0; font-size: 14px;">ARIHANT COLLECTION </h2>
          <div style="font-size: 10px; margin-top: 2px;">Address:Maheshwar Road, Near Daluka Market,Barwaha 451115 District -Khargone</div>
          <div style="font-size: 10px; margin-top: 2px;">Contact:  9039489995 | Insta: Arihant_rental_point</div>
        </div>
        <div class="thermal-title">${invoiceTitle}</div>
        <div class="thermal-row"><span>Invoice</span><span># ${rental.billNo || rental.id}</span></div>
        <div class="thermal-row"><span>Date</span><span>${form.billMakingDate ? new Date(form.billMakingDate).toLocaleDateString('en-IN') : "-"}</span></div>
        <div class="thermal-row"><span>Client</span><span>${customer?.name || rental.customerId}</span></div>
        ${form.instaId ? `<div class="thermal-row"><span>Insta ID</span><span>${form.instaId}</span></div>` : ""}
        <div class="thermal-divider"></div>

        ${thermalPiecesHtml}

        <div class="thermal-row"><span>Total Rent</span><span>${formatCurrencyINR(aggSubtotal)}</span></div>
        ${aggCancellationCharges > 0 ? `<div class="thermal-row" style="color: #e11d48;"><span>Item Cancel Fee</span><span>+${formatCurrencyINR(aggCancellationCharges)}</span></div>` : ""}
        <div class="thermal-row"><span>Security Received</span><span>${formatCurrencyINR(aggSecurity)}</span></div>
        <div class="thermal-row"><span>Discount</span><span>-${formatCurrencyINR(aggDiscount)}</span></div>
        <div class="thermal-row"><span>Total Bill</span><span>${formatCurrencyINR(aggTotal)}</span></div>
        <div class="thermal-row"><span>Amount Paid</span><span>${formatCurrencyINR(aggPaid)}</span></div>
        <div class="thermal-row"><span>Security Refund</span><span>${formatCurrencyINR(aggSecurityRefundDue)}</span></div>
        <div class="thermal-row thermal-total"><span>Balance</span><span>${formatCurrencyINR(aggFinalDue)}</span></div>

        <div class="thermal-divider"></div>
        <div style="font-size: 9px; margin-top: 10px; color: #444;">
          <strong style="font-size: 10px; color: #111;">Terms & Conditions:</strong><br/>
          ${getPoliciesHtml()}
        </div>

        <div class="thermal-signs">
          <div class="thermal-sign-box">
            ${form.signature ? `<img src="${form.signature}" class="thermal-sign-img" />` : ""}
            <div class="thermal-sign-line">Authorized Signature</div>
          </div>
          <div style="text-align: center; margin-top: 10px;">
            <span>${form.confirmationChecked ? "☑" : "☐"} Confirmed</span>
          </div>
        </div>

        <div class="thermal-footer">Thank you for choosing ARIHANT COLLECTION !</div>

      </div>
    `;
  }

  const invoiceNote = form.status === "cancelled"
    ? "Cancellation bill confirms deducted charges and refund status."
    : (form.status === "returned" || form.status === "overdue")
    ? "Final bill confirms rental dues and security refund clearance."
    : form.status === "active"
    ? "Delivery invoice reflects the current balance. Set status to Returned for the final bill."
    : "Booking invoice reflects the advance paid. Change status to Active for delivery or Returned for the final bill.";

  const handleStatusChange = (v: RentalStatus) => {
    console.log('[EditRentalDialog] handleStatusChange called with status:', v);
    if (v === "cancelled") {
      setCancelDialogOpen(true);
      return;
    }
    if (v === "returned") {
      const confirmed = window.confirm("Are all dues clear? Please confirm that all balances are settled before marking as returned.");
      if (!confirmed) return;
    }

    let newPayments = [...form.payments];
    let newSecurityReturned = form.securityReturned;
    let newLostQuantity = form.lostQuantity;


    if (v === "active" && form.status !== "active") {
      const confirmed = window.confirm("Mark this rental as active now?");
      if (!confirmed) return;
      const clearAll = window.confirm("Have you received the full balance? Choose OK to mark full payment as received, Cancel to keep existing payment entries.");
      if (clearAll) {
        newPayments = [{ amount: aggTotal, date: today() }];
        toast.success(`Balance cleared for delivery.`);
      }
    }

    if (v === "returned") {
      if (form.securityAmount > 0 && !form.securityReturned) {
        const securityConfirmed = window.confirm(
          `Has the security amount ${formatCurrencyINR(form.securityAmount)} been returned to the customer and cleared?`,
        );
        if (!securityConfirmed) {
          toast.error("Security amount must be cleared before marking returned");
          return;
        }
        newSecurityReturned = true;
      }

      if (isSafaRental) {
        const returnedInput = window.prompt(
          `Safa rented: ${rentalQuantity}. How many Safa did customer return?`,
          String(Math.max(0, rentalQuantity - form.lostQuantity)),
        );
        if (returnedInput == null) return;
        const returnedQty = Math.max(0, Math.min(rentalQuantity, Number(returnedInput) || 0));
        const lostQty = Math.max(0, rentalQuantity - returnedQty);
        newLostQuantity = lostQty;
        if (lostQty > 0) {
          toast.info(`${lostQty} Safa marked lost. Inventory will reduce when saved.`);
        }
      }
    } else {
      newSecurityReturned = false;
      newLostQuantity = 0;
    }

    const nextFinalDue = (() => {
      return Math.max(0, aggTotal - newPayments.reduce((acc, p) => acc + p.amount, 0));
    })();

    if (v === "returned" && nextFinalDue > 0) {
      toast.error("All dues must be cleared before marking as returned");
      return;
    }

    setForm((c) => ({ ...c, status: v, payments: newPayments, securityReturned: newSecurityReturned, lostQuantity: newLostQuantity }));
    console.log('[EditRentalDialog] Form state updated after status change.');
  };

  const handleSignatureUpload = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please upload an image file for the signature");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error("Signature file must be smaller than 2 MB");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setForm((c) => ({ ...c, signature: (reader.result as string) ?? "" }));
      }
    };
    reader.onerror = () => toast.error("Could not read signature file");
    reader.readAsDataURL(file);
  };

  function shareOnWhatsApp() {
    console.log('[EditRentalDialog] shareOnWhatsApp called.');
    let invoiceTitle = "Invoice";
    if (form.status === "upcoming") invoiceTitle = "Booking Invoice";
    else if (form.status === "active") invoiceTitle = "Delivery Invoice";
    else if (form.status === "returned") invoiceTitle = "Final Invoice";
    else if (form.status === "overdue") invoiceTitle = "Overdue Final Bill";
    else if (form.status === "cancelled") invoiceTitle = "Cancellation Invoice";

    const financialSummary = form.status === "cancelled" ? `
*Status:* CANCELLED
*Advance Paid:* ${formatCurrencyINR(aggPaid)}
*Cancellation Charge Deducted:* -${formatCurrencyINR((mainBillRental as any).cancellationCharge || 0)}
*Refund ${(mainBillRental as any).refundPaid ? "Returned" : "Due"}:* ${formatCurrencyINR((mainBillRental as any).refundAmount ?? Math.max(0, aggPaid - ((mainBillRental as any).cancellationCharge || 0)))}` : `
*Total Rent:* ${formatCurrencyINR(aggSubtotal)}
*Security Received:* ${formatCurrencyINR(aggSecurity)}
*Discount:* -${formatCurrencyINR(aggDiscount)}
*Total Bill:* ${formatCurrencyINR(aggTotal)}
*Amount Paid:* ${formatCurrencyINR(aggPaid)}
*Security Refund:* ${formatCurrencyINR(aggSecurityRefundDue)}
*Balance:* ${formatCurrencyINR(aggFinalDue)}`;

    const message = `*ARIHANT COLLECTION  - ${invoiceTitle}*
      
*Invoice:* ${rental.billNo || rental.id}
*Date:* ${form.billMakingDate ? new Date(form.billMakingDate).toLocaleDateString('en-IN') : "-"}
*Client:* ${customer?.name || rental.customerId}
*Pieces:* 
${piecesData.map((p: any) => `- ${p.rItem?.name || "Unknown"} (${p.r.itemNo || p.r.itemId}) [Qty: ${p.rQuantity}${p.rLostQuantity > 0 ? `, Lost: ${p.rLostQuantity}` : ""} | Del: ${formatDate(p.rDeliveryDate.slice(0, 10))}${p.rDeliveryTime ? ` ${p.rDeliveryTime}` : ""}${p.rDeliveryTimePeriod ? ` (${p.rDeliveryTimePeriod})` : ""} | Return: ${formatDate(p.rEndDate.slice(0, 10))}${p.rEndTime ? ` ${p.rEndTime}` : ""}${p.rEndTimePeriod ? ` (${p.rEndTimePeriod})` : ""}] - ${formatCurrencyINR(p.rSubtotal)}`).join("\n")}
${financialSummary}

Thank you for choosing ARIHANT COLLECTION !`;


    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, "_blank");
  }

  type InvoiceMode = "A4" | "THERMAL";  function getInvoiceContent() {
    let invoiceTitle = "Invoice";
    if (form.status === "upcoming") invoiceTitle = "Booking Invoice";
    else if (form.status === "active") invoiceTitle = "Delivery Invoice";
    else if (form.status === "returned") invoiceTitle = "Final Invoice";
    else if (form.status === "overdue") invoiceTitle = "Overdue Final Bill";
    else if (form.status === "cancelled") invoiceTitle = "Cancellation Invoice";
    const logoUrl = typeof window !== "undefined" ? `${window.location.origin}/logo.png` : "/logo.png";


    const piecesHtml = piecesData.map(({ r, rItem, isCancelled, rCancelCharge, rStartDate, rEndDate, rDeliveryDate, rDeliveryTime, rDeliveryTimePeriod, rEndTime, rEndTimePeriod, rRate, rSubtotal, rQuantity, rLostQuantity }) => `
      <tr style="${isCancelled ? "background-color: #fff1f2;" : ""}">
        <td>${rItem?.image ? `<img src="${rItem.image}" style="width: 35px; height: 45px; object-fit: cover; border-radius: 3px;" />` : ""}</td>
        <td>
          <strong>${rItem?.name || "Unknown item"}</strong>
          ${isCancelled ? `<br/><span style="color: #e11d48; font-weight: bold; font-size: 9px;">[CANCELLED${rCancelCharge > 0 ? ` - Fee: ${formatCurrencyINR(rCancelCharge)}` : ""}]</span>` : `<br/><span style="font-size: 9px; color: #666;">Qty: ${rQuantity}${rLostQuantity > 0 ? ` | Lost: ${rLostQuantity}` : ""} | Del: ${formatDate(rDeliveryDate.slice(0, 10))}${rDeliveryTime ? ` ${rDeliveryTime}` : ""}${rDeliveryTimePeriod ? ` (${rDeliveryTimePeriod})` : ""} | Return: ${formatDate(rEndDate.slice(0, 10))}${rEndTime ? ` ${rEndTime}` : ""}${rEndTimePeriod ? ` (${rEndTimePeriod})` : ""}</span>`}
        </td>
        <td>${r.itemNo || r.itemId}</td>
        <td class="text-right" style="${isCancelled ? "text-decoration: line-through; color: #888;" : ""}">${formatCurrencyINR(rRate)}</td>
        <td class="text-right">${isCancelled ? (rCancelCharge > 0 ? formatCurrencyINR(rCancelCharge) : "-") : formatCurrencyINR(rSubtotal)}</td>
      </tr>
    `).join("");

    return `
      <style>
        .header { display: flex; align-items: center; border-bottom: 2px solid #d4af37; padding-bottom: 6px; margin-bottom: 10px; }
        .logo { width: 50px; height: 50px; margin-right: 15px; border-radius: 50%; border: 1px solid #eee; object-fit: cover; }
        .company-info h1 { margin: 0; font-size: 18px; color: #111; letter-spacing: 1.2px; text-transform: uppercase; }
        .company-info p { margin: 2px 0 0 0; color: #666; font-size: 10px; letter-spacing: 1px; text-transform: uppercase; }
        .invoice-title { margin-left: auto; text-align: right; }
        .invoice-title h2 { margin: 0; color: #d4af37; font-size: 22px; letter-spacing: 1.2px; text-transform: uppercase; }
        .invoice-title p { margin: 2px 0 0 0; font-size: 11px; color: #555; }
        .grid { display: flex; justify-content: space-between; margin-bottom: 10px; gap: 15px; }
        .col { flex: 1; }
        .label { font-size: 9px; color: #888; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 2px; }
        .value { font-size: 11px; margin: 0 0 2px 0; line-height: 1.3; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
        th, td { padding: 4px 6px; text-align: left; border-bottom: 1px solid #eaeaea; font-size: 11px; }
        th { font-size: 9px; text-transform: uppercase; color: #666; letter-spacing: 0.5px; border-bottom: 2px solid #222; }
        .text-right { text-align: right; }
        .summary-box { width: 50%; margin-left: auto; }
        .row { display: flex; justify-content: space-between; padding: 3px 0; border-bottom: 1px solid #eaeaea; font-size: 11px; }
        .row.total { font-weight: bold; font-size: 13px; border-top: 2px solid #222; border-bottom: none; padding-top: 6px; margin-top: 4px; color: #d4af37; }
        .signatures { display: flex; justify-content: space-between; margin-top: 20px; page-break-inside: avoid; }
        .sign-box { flex: 0 0 40%; text-align: center; min-height: 50px; border-bottom: 1px solid #222; display: flex; flex-direction: column; justify-content: flex-end; padding-bottom: 4px; }
        .sign-box p { margin: 0; font-size: 10px; text-transform: uppercase; letter-spacing: 1px; color: #666; }
        .sign-img { max-height: 45px; max-width: 100%; margin: 0 auto 4px auto; object-fit: contain; }
        .invoice-half { min-height: 100%; padding: 5mm 0; box-sizing: border-box; font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #222; position: relative; z-index: 1; }
        .watermark { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%) rotate(-45deg); font-size: 60px; color: rgba(212, 175, 55, 0.1); z-index: -1; white-space: nowrap; pointer-events: none; font-weight: bold; }
        tr { page-break-inside: avoid; }
      </style>
      <div class="invoice-half">
        <div class="watermark">ARIHANT COLLECTION </div>
        <div style="text-align: center; font-size: 14px; font-weight: bold; color: #d4af37; margin-bottom: 12px;">
          <div style="margin-bottom: 4px;">॥ श्री आशापुरा माताय नमः॥</div>
          <div>॥ श्री नाकोड़ा पार्श्वनाथाय नमः ॥</div>
        </div>
        <div class="header">
          <img class="logo" src="${logoUrl}" alt="ARIHANT COLLECTION logo" width="50" height="50" style="width: 50px !important; height: 50px !important; min-width: 50px; min-height: 50px; max-width: 50px; max-height: 50px; border-radius: 50%; object-fit: cover; border: 1px solid #eee; margin-right: 15px; display: block;" />
          <div class="company-info">
            <h1 style="margin-bottom: 4px;">ARIHANT COLLECTION </h1>
            <p style="text-transform: none; margin-bottom: 2px;">Address:Maheshwar Road, Near Daluka Market,Barwaha 451115 District -Khargone</p>
            <p style="text-transform: none; margin-bottom: 2px; color: #111;">Contact: <strong> 9039489995</strong> | Insta: <strong>Arihant_rental_point</strong></p>
          </div>
          <div class="invoice-title">
            <h2>${invoiceTitle}</h2>
            <p># ${rental.billNo || rental.id}</p>
            <p>Date: ${form.billMakingDate ? new Date(form.billMakingDate).toLocaleDateString('en-IN') : "-"}</p>
          </div>
        </div>
        
        <div class="grid">
          <div class="col">
            <div class="label">Billed To</div>
            <p class="value"><strong>${customer?.name || rental.customerId}</strong></p>
            <p class="value">${customer?.email || ""}</p>
            <p class="value">${customer?.phone || ""}</p>
            <p class="value">${form.address || rental.address || ""}</p>
            ${form.instaId ? `<p class="value"><strong>Insta ID:</strong> ${form.instaId}</p>` : ""}
          </div>
          <div class="col" style="text-align: right;">
            <div class="label">Rental Details</div>
            <p class="value"><strong>Status:</strong> ${form.status.toUpperCase()}</p>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th style="width: 60px;">Image</th>
              <th>Item Description & Dates</th>
              <th>Item No</th>
              <th class="text-right">Rate</th>
              <th class="text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${piecesHtml}
          </tbody>
        </table>

        <div class="summary-box">
          ${form.status === "cancelled" ? `
            <div class="row"><span style="color: #e11d48; font-weight: bold;">Status</span><span style="color: #e11d48; font-weight: bold;">CANCELLED</span></div>
            <div class="row"><span>Total Advance Paid</span><span>${formatCurrencyINR(aggPaid)}</span></div>
            <div class="row"><span style="color: #e11d48;">Cancellation Charges Deducted</span><span style="color: #e11d48;">-${formatCurrencyINR((mainBillRental as any).cancellationCharge || 0)}</span></div>
            <div class="row total" style="color: #059669; border-top: 2px solid #059669;"><span>Refund ${(mainBillRental as any).refundPaid ? "Returned" : "Due"}</span><span>${formatCurrencyINR((mainBillRental as any).refundAmount ?? Math.max(0, aggPaid - ((mainBillRental as any).cancellationCharge || 0)))}</span></div>
          ` : `
            <div class="row"><span>Total Rent</span><span>${formatCurrencyINR(aggSubtotal)}</span></div>
            ${aggCancellationCharges > 0 ? `<div class="row"><span style="color: #e11d48;">Item Cancellation Charges</span><span style="color: #e11d48;">+${formatCurrencyINR(aggCancellationCharges)}</span></div>` : ""}
            <div class="row"><span>Security Deposit</span><span>${formatCurrencyINR(aggSecurity)}</span></div>
            <div class="row"><span>Discount</span><span>-${formatCurrencyINR(aggDiscount)}</span></div>
            <div class="row"><span>Total Bill</span><span>${formatCurrencyINR(aggTotal)}</span></div>
            ${(form.payments || []).length > 0 ? `
              <div class="row" style="padding-top: 4px; margin-top: 2px; border-top: 1px solid #eaeaea; flex-direction: column; align-items: flex-start; gap: 2px;">
                <div style="width: 100%; display: flex; justify-content: space-between;"><strong>Payments Received</strong></div> 
                ${(form.payments || []).map((p: { date: string; amount: number }) => `<div style="width: 100%; display: flex; justify-content: space-between; font-size: 10px; color: #333;"><span>Paid on ${formatDate(p.date)}</span><span>-${formatCurrencyINR(p.amount)}</span></div>`).join('')}
              </div>
            ` : ''}
            <div class="row"><span>Security Refund</span><span>${formatCurrencyINR(aggSecurityRefundDue)}</span></div>
            <div class="row total"><span>Balance</span><span>${formatCurrencyINR(aggFinalDue)}</span></div>
          `}
        </div>

        <div style="margin-top: 20px; font-size: 10px; color: #555; border-top: 1px solid #eaeaea; padding-top: 10px; line-height: 1.5;">
          <strong style="color: #222; font-size: 11px;">Terms & Conditions:</strong><br/>
          ${getPoliciesHtml()}
        </div>

        <div class="signatures" style="margin-top: 30px; display: flex; justify-content: space-between; align-items: flex-end;">
          <div style="display: flex; align-items: flex-end; gap: 20px; flex: 1;">
            <div class="sign-box" style="flex: 1;">
              ${form.signature ? `<img src="${form.signature}" class="sign-img" />` : ""}
              <p>Authorized Signature</p>
            </div>
            <div style="padding-bottom: 5px;">
              <p class="value"><span style="font-size: 22px; vertical-align: middle;">${form.confirmationChecked ? "☑" : "☐"}</span> <strong style="vertical-align: middle;">Confirmed</strong></p>
            </div>
          </div>
          <div class="sign-box" style="flex: 1;">
            <p>Client Signature</p>
          </div>
        </div>
      </div>
    `;
  }

    function getInvoiceHtml(mode: InvoiceMode = "A4") {
    if (mode === "THERMAL") {
      return `
        <html>
          <head>
            <title>Invoice ${rental.id}</title>
            <style>
              @page { size: 80mm auto; margin: 0; }
              body { margin: 0; padding: 0; }
              .thermal { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; padding: 10px 6px; color: #111; font-size: 11px; }
              .thermal-title { text-align: center; font-weight: 800; letter-spacing: 1px; margin-bottom: 6px; }
              .thermal-row { display: flex; justify-content: space-between; gap: 10px; margin: 3px 0; }
              .thermal-divider { border-top: 1px dashed #bbb; margin: 10px 0; }
              .thermal-item-name { font-weight: 800; margin-top: 6px; }
              .thermal-item-sub { margin-top: 2px; color: #666; font-size: 10px; }
              .thermal-total { font-weight: 800; }
              .thermal-signs { margin-top: 14px; }
              .thermal-sign-box { border-top: 1px solid #222; padding-top: 12px; display: flex; flex-direction: column; align-items: center; }
              .thermal-sign-img { max-height: 50px; max-width: 100%; margin-bottom: 4px; }
              .thermal-sign-line { font-size: 10px; text-transform: uppercase; letter-spacing: 0.8px; color: #666; margin-top: 2px; }
              .thermal-footer { text-align: center; margin-top: 12px; font-size: 10px; color: #555; }
            </style>
          </head>
          <body>
            ${renderThermalBody()}
          </body>
        </html>
      `;
    }

    return `
      <html>
        <head>
          <title>Invoice ${rental.id}</title>
          <style>
            @page { size: A4; margin: 10mm 15mm; }
            body { margin: 0; padding: 0; background: #fff; }
          </style>
        </head>
        <body>
          ${getInvoiceContent()}
        </body>
      </html>
    `;
  }

  async function downloadBill() {
    if (typeof window === "undefined") return;

    toast.info("Generating PDF...");

    // @ts-ignore
    const html2pdf = (await import("html2pdf.js")).default;

    const filenameSafe = `${rental.billNo || "Invoice"}-${rental.id}`.replace(
      /[^a-z0-9-_]/gi,
      "-",
    );
    const filename = `Invoice-${filenameSafe}.pdf`;

    try {
      const htmlString = `
        <div id="pdf-container" style="background-color: #ffffff; color: #000000; padding: 0; margin: 0; width: 100%;">
          <style>
            #pdf-container, #pdf-container * {
              border-color: #e5e7eb !important;
              outline-color: #e5e7eb !important;
            }
          </style>
          ${getInvoiceContent()}
        </div>
      `;

      await html2pdf()
        .set({
          margin: 10,
          filename,
          image: { type: "jpeg", quality: 0.98 },
          html2canvas: {
            scale: 2,
            useCORS: true,
            backgroundColor: "#ffffff",
            ignoreElements: (element: Element) => {
              if (element.tagName === "STYLE" || element.tagName === "LINK") {
                const href = (element as HTMLLinkElement).href || "";
                if (href.includes("fonts.googleapis") || href.includes("fonts.gstatic")) return false;
                if (element.closest && element.closest("#pdf-container")) return false;
                return true;
              }
              return false;
            },
          },
          jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
        })
        .from(htmlString)
        .save();


      toast.success("Bill downloaded as PDF");
    } catch (err) {
      console.error(err);
      toast.error("Failed to generate PDF bill");
    }
  }

  async function handleQuickPayment() {
    const amount = parseFloat(quickPayAmount);
    if (!amount || amount <= 0) {
      toast.error("Sahi amount darj karein (0 se zyada hona chahiye).");
      quickPayInputRef.current?.focus();
      return;
    }
    setCollectingPayment(true);
    try {
      const todayStr = new Date().toISOString().slice(0, 10);
      const existingPayments = relatedRentals.flatMap((r: Rental) => r.payments || []);
      const newPayment = { amount, date: todayStr };
      const combinedPayments = [...existingPayments, newPayment];
      // Save to the bill representative piece
      await updateRental(billRental.id, {
        payments: combinedPayments,
        advance: combinedPayments.reduce((s: number, p: { amount: number }) => s + Number(p.amount || 0), 0),
      } as any);
      // Refresh local form payments so UI updates immediately
      setForm((c) => ({ ...c, payments: combinedPayments }));
      toast.success(`${formatCurrencyINR(amount)} jama ho gaya!`);
      setQuickPayAmount("");
    } catch (err) {
      console.error(err);
      toast.error("Payment save nahi ho saki. Dobara try karein.");
    } finally {
      setCollectingPayment(false);
    }
  }

  function startEditPayment(idx: number, p: { amount: number; date: string }) {
    setEditingPaymentIdx(idx);
    setEditPaymentAmount(String(p.amount || 0));
    setEditPaymentDate(p.date ? String(p.date).slice(0, 10) : today());
  }

  function cancelEditPayment() {
    setEditingPaymentIdx(null);
    setEditPaymentAmount("");
    setEditPaymentDate("");
  }

  async function handleSavePaymentEdit(idx: number) {
    const newAmt = parseFloat(editPaymentAmount);
    if (isNaN(newAmt) || newAmt <= 0) {
      toast.error("Sahi amount darj karein (0 se zyada hona chahiye).");
      return;
    }
    if (!editPaymentDate) {
      toast.error("Sahi date darj karein.");
      return;
    }

    setUpdatingPayment(true);
    try {
      const currentPayments = [...(form.payments || [])];
      if (idx >= 0 && idx < currentPayments.length) {
        currentPayments[idx] = { amount: newAmt, date: editPaymentDate };
      }

      const totalAdvance = currentPayments.reduce((s: number, p: { amount: number }) => s + Number(p.amount || 0), 0);

      await updateRental(billRental.id, {
        payments: currentPayments,
        advance: totalAdvance,
      } as any);

      setForm((c) => ({ ...c, payments: currentPayments }));
      toast.success("Payment update ho gayi!");
      setEditingPaymentIdx(null);
    } catch (err) {
      console.error(err);
      toast.error("Payment update nahi ho saki.");
    } finally {
      setUpdatingPayment(false);
    }
  }

  async function handleDeletePayment(idx: number) {
    const pToDelete = (form.payments || [])[idx];
    if (!pToDelete) return;

    if (!window.confirm(`Kya aap yeh payment (${formatCurrencyINR(pToDelete.amount)}) delete karna chahte hain?`)) {
      return;
    }

    setUpdatingPayment(true);
    try {
      const currentPayments = (form.payments || []).filter((_: any, i: number) => i !== idx);
      const totalAdvance = currentPayments.reduce((s: number, p: { amount: number }) => s + Number(p.amount || 0), 0);

      await updateRental(billRental.id, {
        payments: currentPayments,
        advance: totalAdvance,
      } as any);

      setForm((c) => ({ ...c, payments: currentPayments }));
      toast.success("Payment delete ho gayi!");
      if (editingPaymentIdx === idx) {
        setEditingPaymentIdx(null);
      }
    } catch (err) {
      console.error(err);
      toast.error("Payment delete nahi ho saki.");
    } finally {
      setUpdatingPayment(false);
    }
  }

  function printInvoice() {
    if (typeof window === "undefined") return;

    const invoiceHtml = getInvoiceHtml("A4");
    if (!printInvoiceHtml(invoiceHtml)) {
      toast.error("Unable to open print window.");
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    console.log('[EditRentalDialog] handleSubmit called.');
    e.preventDefault();
    const ensuredBillNo = await ensureBillNo();
    const parsed = schema.safeParse(form);
    if (!parsed.success) {
      const errorMessage = parsed.error.issues[0]?.message ?? "Invalid input";
      toast.error(errorMessage);
      console.error('[EditRentalDialog] Form validation failed:', parsed.error.issues);
      return;
    }

    if (!rentalItem) {
      toast.error("Selected piece not found");
      return;
    }

    const targetBillNo = (parsed.data.billNo || ensuredBillNo || mainBillRental.billNo || rental.billNo || "").trim();

    const newStart = new Date(parsed.data.startDate || parsed.data.deliveryDate);
    newStart.setHours(0, 0, 0, 0);
    const newEnd = new Date(parsed.data.endDate);
    newEnd.setHours(0, 0, 0, 0);

    const overlappingRental = rentals.find((r) => {
      if (r.id === rental.id) return false;
      if (r.itemId !== rental.itemId) return false;
      if (r.status === "returned" || r.status === "cancelled") return false;

      const existingStart = new Date(r.startDate || r.deliveryDate || "");
      existingStart.setHours(0, 0, 0, 0);
      const existingEnd = new Date(r.endDate || "");
      existingEnd.setHours(0, 0, 0, 0);

      return newStart.getTime() <= existingEnd.getTime() && newEnd.getTime() >= existingStart.getTime();
    });

    if (overlappingRental) {
      toast.error(`This piece is already booked from ${formatDate(overlappingRental.startDate)} to ${formatDate(overlappingRental.endDate)}.`);
      return;
    }

    for (const entry of relatedRentals) {
      const entryEditor = itemEditors[entry.id] || createItemEditorState(entry);
      const currentItemId = entryEditor.itemId || entry.itemId;
      const itm = items.find((i) => i.id === currentItemId || i.customId === currentItemId || (entryEditor.itemNo && (i.customId?.toLowerCase() === entryEditor.itemNo.trim().toLowerCase() || i.id?.toLowerCase() === entryEditor.itemNo.trim().toLowerCase())));
      if (!itm) {
        toast.error(`Item "${entryEditor.itemNo || currentItemId}" is not in inventory`);
        return;
      }
    }

    const seenPendingItemIds = new Set<string>();
    const validatedPendingPieces: Array<{ piece: (typeof pendingPieces)[number]; item: (typeof items)[number] }> = [];
    for (let idx = 0; idx < pendingPieces.length; idx++) {
      const p = pendingPieces[idx];
      const trimmedNo = (p.itemNo || "").trim();
      const itm = items.find(
        (i) =>
          i.id === p.itemId ||
          i.customId === p.itemId ||
          (trimmedNo &&
            (String(i.customId || "").toLowerCase() === trimmedNo.toLowerCase() ||
              String(i.id || "").toLowerCase() === trimmedNo.toLowerCase())),
      );
      if (!itm) {
        toast.error(`New Piece ${relatedRentals.length + idx + 1}: Please select a valid item from inventory`);
        return;
      }
      if (seenPendingItemIds.has(itm.id)) {
        toast.error(`Duplicate item "${itm.name}" (${itm.customId || itm.id}) in newly added pieces`);
        return;
      }
      seenPendingItemIds.add(itm.id);

      const pStart = new Date(p.deliveryDate);
      pStart.setHours(0, 0, 0, 0);
      const pEnd = new Date(p.endDate);
      pEnd.setHours(0, 0, 0, 0);
      if (Number.isNaN(pStart.getTime()) || Number.isNaN(pEnd.getTime()) || pEnd < pStart) {
        toast.error(`New Piece ${relatedRentals.length + idx + 1}: Return date must be on or after delivery date`);
        return;
      }

      if (!isSafaItem(itm)) {
        const conflict = rentals.find((r) => {
          if (r.itemId !== itm.id && r.itemId !== itm.customId) return false;
          if (r.status === "returned" || r.status === "cancelled") return false;
          const existingStart = new Date(r.startDate || r.deliveryDate || "");
          existingStart.setHours(0, 0, 0, 0);
          const existingEnd = new Date(r.endDate || "");
          existingEnd.setHours(0, 0, 0, 0);
          return pStart.getTime() <= existingEnd.getTime() && pEnd.getTime() >= existingStart.getTime();
        });
        if (conflict) {
          toast.error(`"${itm.name}" (${itm.customId || itm.id}) is already booked from ${formatDate(conflict.startDate)} to ${formatDate(conflict.endDate)}.`);
          return;
        }
      }

      validatedPendingPieces.push({ piece: p, item: itm });
    }

    setLoading(true);
    try {
      const updatedPayments = (form.payments ?? []) as Array<{ amount: number; date: string; }>;
      console.log('[EditRentalDialog] Preparing updates for submission. Payments to be saved:', updatedPayments);
      const updates = await Promise.all(
        relatedRentals.map(async (entry) => {
          const entryEditor = itemEditors[entry.id] || createItemEditorState(entry);
          const entryItem = getItem(entryEditor.itemId || entry.itemId);
          const entrySubtotal = (Number(entryEditor.rate) || 0) * (isSafaItem(entryItem) ? Math.max(1, Number(entryEditor.quantity) || 1) : 1);
          const payload = {
            itemId: entryEditor.itemId || entry.itemId,
            itemNo: entryEditor.itemNo || entry.itemNo,
            billNo: targetBillNo || entryEditor.billNo || "",
            address: parsed.data.address ?? entryEditor.address ?? "",
            deliveryDate: entryEditor.deliveryDate,
            deliveryTime: entryEditor.deliveryTime,
            deliveryTimePeriod: entryEditor.deliveryTimePeriod,
            startDate: entryEditor.deliveryDate || entryEditor.startDate,
            endDate: entryEditor.endDate,
            endTime: entryEditor.endTime,
            endTimePeriod: entryEditor.endTimePeriod,
            rate: entryEditor.rate,
            quantity: entryEditor.quantity,
            lostQuantity: entryEditor.lostQuantity,
            // Only the bill representative carries the consolidated payments. Siblings
            // send an empty array so any stray payments on them are cleared WITHOUT
            // wiping the representative's payments (guarded on the backend).
            payments: entry.id === billRental.id ? updatedPayments : [],
            advance: entry.id === billRental.id ? updatedPayments.reduce<number>((sum, p) => sum + Number(p.amount || 0), 0) : 0,
            discount: entryEditor.discount,
            securityAmount: entry.id === billRental.id ? entryEditor.securityAmount : entry.securityAmount,
            securityReturned: entry.id === billRental.id ? entryEditor.securityReturned ?? false : entry.securityReturned,
            ...(entryEditor.securityReturned && entry.id === billRental.id ? { securityReturnedAt: new Date().toISOString() } : {}),
            remarkCompleted: entryEditor.remarkCompleted ?? false,
            remarkConfirmedBy: entryEditor.remarkConfirmedBy ?? "",
            drycleanCompleted: entryEditor.drycleanCompleted ?? false,
            drycleanCompletedBy: entryEditor.drycleanCompletedBy ?? "",
            drycleanAdminConfirmed: entryEditor.drycleanAdminConfirmed ?? false,
            drycleanAdminConfirmedBy: entryEditor.drycleanAdminConfirmedBy ?? "",
            ...(entryEditor.drycleanAdminConfirmed && !(entry as any).drycleanAdminConfirmed ? { drycleanAdminConfirmedAt: new Date().toISOString() } : {}),
            remark: entryEditor.remark ?? "",
            signature: entryEditor.signature ?? "",
            status: entryEditor.status,
            total: entrySubtotal,
            ownerNumber: entryEditor.ownerNumber ?? "",
            instaId: entryEditor.instaId ?? "",
            billMakingDate: entryEditor.billMakingDate ?? "",
            confirmationChecked: entryEditor.confirmationChecked ?? false,
          };

          console.log(`[EditRentalDialog] Payload for rental ${entry.id}:`, payload);
          const updated = await updateRental(entry.id, payload);
          if (entryItem && isSafaItem(entryItem)) {
            const previousLost = Number((entry as any).lostQuantity) || 0;
            const nextLost = entryEditor.status === "returned" ? entryEditor.lostQuantity : 0;
            const lostDelta = nextLost - previousLost;
            if (lostDelta !== 0) {
              const currentStock = Number((entryItem as any).quantity) || 0;
              await updateItem(entryItem.id, {
                quantity: Math.max(0, currentStock - lostDelta),
              } as any);
            }
          }
          return updated;
        }),
      );

      if (validatedPendingPieces.length > 0) {
        await addRental({
          customerId: rental.customerId,
          billNo: targetBillNo,
          address: parsed.data.address ?? form.address ?? "",
          pieces: validatedPendingPieces.map(({ piece, item }) => ({
            itemId: item.customId || item.id,
            itemNo: piece.itemNo || item.customId || item.id,
            deliveryDate: piece.deliveryDate,
            endDate: piece.endDate,
            deliveryTime: piece.deliveryTime || "10:00",
            deliveryTimePeriod: piece.deliveryTimePeriod || "Morning",
            endTime: piece.endTime || "10:00",
            endTimePeriod: piece.endTimePeriod || "Morning",
            rate: Number(piece.rate) || 0,
            quantity: isSafaItem(item) ? Math.max(1, Number(piece.quantity) || 1) : 1,
            remark: piece.remark || "",
            status: parsed.data.status,
          })),
          advance: 0,
          payments: [],
          discount: 0,
          securityAmount: 0,
          billMakingDate: form.billMakingDate,
          instaId: form.instaId ?? "",
          ownerNumber: form.ownerNumber ?? "",
          confirmationChecked: Boolean(form.confirmationChecked),
          signature: form.signature ?? "",
          status: parsed.data.status,
        });
        setPendingPieces([]);
      }

      const updated = updates[0];
      onUpdated?.(updated);
      toast.success(
        validatedPendingPieces.length > 0
          ? `Bill ${targetBillNo || rental.id} updated (${validatedPendingPieces.length} piece(s) added)`
          : `${relatedRentals.length} rental item(s) updated`,
      );
      console.log('[EditRentalDialog] Submission successful.');
      setOpen(false);
    } catch (err) {
      console.error(err);
      const errorMessage = err instanceof Error ? err.message : `Failed to update rental ${rental.id}`;
      toast.error(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">Edit Rental</DialogTitle>
          <DialogDescription>Update the rental details and ledger totals.</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-6 mt-2">
          {/* General Info Section */}
          <div className="space-y-4 rounded-lg border border-border bg-secondary/10 p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground border-b border-border pb-2">Bill Details</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="grid gap-2">
                <Label htmlFor="billNo">Bill No</Label>
                <Input
                  id="billNo"
                  value={form.billNo}
                  onChange={(e) => setForm((c) => ({ ...c, billNo: e.target.value }))}
                  placeholder={billNoLoading ? "Generating..." : "Enter bill number"}
                  maxLength={40}
                />
              </div>
              <div className="grid gap-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="status">Status</Label>
                  {form.status !== "cancelled" && form.status !== "returned" && (
                    <button
                      type="button"
                      onClick={() => setCancelDialogOpen(true)}
                      className="text-[11px] text-rose-500 hover:text-rose-600 hover:underline inline-flex items-center gap-1 font-medium"
                    >
                      <Ban className="h-3 w-3" /> Cancel order
                    </button>
                  )}
                </div>
                <Select
                  value={form.status}
                  onValueChange={(v) => handleStatusChange(v as RentalStatus)}
                >
                  <SelectTrigger id="status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(["upcoming", "active", "returned", "overdue", "cancelled"] as const).map((s) => (
                      <SelectItem key={s} value={s}>
                        {s[0].toUpperCase() + s.slice(1)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="address">Delivery Address</Label>
                <Input
                  id="address"
                  value={form.address}
                  onChange={(e) => setForm((c) => ({ ...c, address: e.target.value }))}
                  placeholder="Street, city, landmark"
                  maxLength={200}
                />
              </div>
            </div>
          </div>

          {/* Cancelled Order Banner */}
          {form.status === 'cancelled' && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-rose-500 font-semibold text-sm">
                  <Ban className="h-4 w-4" />
                  <span>This Order is Cancelled (ऑर्डर रद्द किया गया है)</span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCancelDialogOpen(true)}
                  className="h-7 text-xs border-rose-500/40 text-rose-500 hover:bg-rose-500/20"
                >
                  <Ban className="h-3 w-3 mr-1" />
                  Edit Cancellation Fee
                </Button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 text-xs">
                <div>
                  <span className="text-muted-foreground block text-[11px]">Advance Received:</span>
                  <span className="font-semibold text-foreground">{formatCurrencyINR(aggPaid)}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[11px]">Cancellation Charge:</span>
                  <span className="font-semibold text-rose-500">
                    {formatCurrencyINR((mainBillRental as any).cancellationCharge || 0)}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[11px]">Refund Amount:</span>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    {formatCurrencyINR((mainBillRental as any).refundAmount ?? Math.max(0, aggPaid - ((mainBillRental as any).cancellationCharge || 0)))}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[11px]">Refund Status:</span>
                  <span className="font-medium text-foreground">
                    {(mainBillRental as any).refundPaid ? "✅ Paid to Customer" : "⏳ Pending Refund"}
                  </span>
                </div>
              </div>
              {(mainBillRental as any).cancellationReason && (
                <div className="text-[11px] text-muted-foreground pt-1 border-t border-rose-500/20">
                  <span className="font-medium text-foreground">Reason:</span> {(mainBillRental as any).cancellationReason}
                </div>
              )}
            </div>
          )}

          {/* Rental Pieces Section */}
          <div className="space-y-4 rounded-lg border border-border bg-secondary/10 p-4">
            <div className="flex items-center justify-between border-b border-border pb-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Rental Pieces ({relatedRentals.length + pendingPieces.length})
              </h3>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-xs text-gold hover:text-gold/80 hover:bg-gold/10 inline-flex items-center gap-1 h-7"
                onClick={addPendingPiece}
              >
                <Plus className="h-3.5 w-3.5" /> Add piece
              </Button>
            </div>
            <div className="space-y-4">
              {relatedRentals.map((entry, index) => {
                const editor = itemEditors[entry.id];
                if (!editor) return null; // Guard against rendering before editor state is ready
                const currentItemId = editor.itemId || entry.itemId;
                const entryItem = getItem(currentItemId);
                const entryIsSafa = isSafaItem(entryItem); 
                const entryQty = entryIsSafa ? Math.max(1, Number(editor.quantity) || 1) : 1;
                const entrySubtotal = (Number(editor.rate) || 0) * entryQty;
                return (
                  <div key={entry.id} className="rounded-md border border-border bg-background p-4 space-y-3 shadow-sm">
                    {/* Piece Header Bar */}
                    <div className="flex items-center justify-between border-b border-border/60 pb-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-gold uppercase tracking-wider">
                          Piece {index + 1} ({editor.itemNo || entryItem?.customId || "Piece"})
                        </span>
                        {(entry.status === 'cancelled' || editor.status === 'cancelled') && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-600/15 text-rose-600 border border-rose-500/30 flex items-center gap-1">
                            <Ban className="h-3 w-3" /> Cancelled
                            {Number(entry.cancellationCharge || 0) > 0 && ` (Fee: ${formatCurrencyINR(Number(entry.cancellationCharge))})`}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`text-xs font-semibold ${entry.status === 'cancelled' || editor.status === 'cancelled' ? 'line-through text-muted-foreground' : 'text-foreground'}`}>
                          {formatCurrencyINR(entrySubtotal)}
                        </span>

                        {/* Cancel/Edit Cancellation Fee Button for this Piece */}
                        {(entry.status === 'cancelled' || editor.status === 'cancelled') ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-[11px] px-2 border-rose-500/30 text-rose-500 hover:bg-rose-500/10 inline-flex items-center gap-1"
                            title="Edit cancellation charge for this piece"
                            onClick={() => {
                              setSelectedCancelPiece(entry);
                              setCancelDialogOpen(true);
                            }}
                          >
                            <Ban className="h-3.5 w-3.5" /> Edit Fee
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 text-[11px] px-2 text-rose-500 hover:bg-rose-500/10 hover:text-rose-600 inline-flex items-center gap-1"
                            title="Cancel this piece with cancellation charges"
                            onClick={() => {
                              setSelectedCancelPiece(entry);
                              setCancelDialogOpen(true);
                            }}
                          >
                            <Ban className="h-3.5 w-3.5" /> Cancel Item
                          </Button>
                        )}

                        {relatedRentals.length > 1 && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-destructive hover:bg-destructive/10 hover:text-destructive"
                            title="Remove this item"
                            onClick={async () => {
                              if (!window.confirm(`Remove "${entryItem?.name || entry.itemNo || "this piece"}" from this bill?`)) return;
                              try {
                                await deleteRental(entry.id);
                                toast.success("Item removed from bill");
                              } catch (err) {
                                console.error(err);
                                toast.error("Failed to remove item");
                              }
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* Select Piece, Item No, Rate (INR) */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 mb-2">
                      {/* Select Piece Dropdown */}
                      <div className="grid gap-1.5 sm:col-span-5 min-w-0">
                        <div className="flex items-center justify-between">
                          <Label className="text-xs font-medium">Select Piece</Label>
                          <button
                            type="button"
                            onClick={() => setAddInventoryOpen(true)}
                            className="text-[11px] text-gold hover:underline inline-flex items-center gap-1"
                          >
                            <Plus className="h-3 w-3" /> New inventory item
                          </button>
                        </div>
                        <Select
                          value={editor.itemId || entry.itemId}
                          onValueChange={(selectedItemId) => {
                            const selectedItem = items.find((i) => i.id === selectedItemId || i.customId === selectedItemId);
                            updateItemEditor(entry.id, {
                              itemId: selectedItem?.id || selectedItemId,
                              itemNo: selectedItem?.customId || selectedItem?.id || "",
                              rate: selectedItem?.pricePerDay ?? editor.rate,
                              quantity: isSafaItem(selectedItem) ? Math.max(1, Number(editor.quantity) || 1) : 1,
                            });
                          }}
                        >
                          <SelectTrigger className="[&>span]:truncate h-10">
                            <SelectValue placeholder="Choose a piece..." />
                          </SelectTrigger>
                          <SelectContent>
                            {items.map((i) => (
                              <SelectItem key={i.id} value={i.id}>
                                ({i.customId || i.id}) {i.name} - {formatCurrencyINR(i.pricePerDay)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      {/* Item No Input */}
                      <div className="grid gap-1.5 sm:col-span-4 min-w-0">
                        <div className="flex items-center justify-between">
                          <Label className="text-xs font-medium">Item No</Label>
                          {(() => {
                            const trimmed = (editor.itemNo ?? "").trim();
                            if (!trimmed) return null;
                            const matched = items.find(i => String(i.customId || '').toLowerCase() === trimmed.toLowerCase() || String(i.id || '').toLowerCase() === trimmed.toLowerCase());
                            if (matched) {
                              return (
                                <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                                  ✓ {matched.name}
                                </span>
                              );
                            }
                            return (
                              <span className="text-xs font-semibold text-red-600 dark:text-red-400 flex items-center gap-1">
                                ✕ Not in inventory
                              </span>
                            );
                          })()}
                        </div>
                        <Input
                          className="h-10"
                          value={editor.itemNo ?? ""}
                          placeholder="Item No (e.g. 2990)"
                          onChange={(e) => {
                            const itemNo = e.target.value;
                            const trimmed = itemNo.trim();
                            const found = trimmed ? items.find((i) => String(i.customId || '').toLowerCase() === trimmed.toLowerCase() || String(i.id || '').toLowerCase() === trimmed.toLowerCase()) : undefined;
                            if (found) {
                              updateItemEditor(entry.id, {
                                itemNo,
                                itemId: found.id,
                                rate: found.pricePerDay ?? editor.rate,
                                quantity: isSafaItem(found) ? Math.max(1, Number(editor.quantity) || 1) : 1,
                              });
                            } else {
                              updateItemEditor(entry.id, { itemNo, itemId: "", rate: 0 });
                            }
                          }}
                        />
                      </div>

                      {/* Rate Input */}
                      <div className="grid gap-1.5 sm:col-span-3 min-w-0">
                        <Label className="text-xs font-medium">Rate (INR)</Label>
                        <Input
                          className="h-10"
                          type="number"
                          min={0}
                          value={editor.rate ?? 0}
                          onChange={(e) => updateItemEditor(entry.id, { rate: Number(e.target.value) })}
                        />
                      </div>
                    </div>

                    {/* Safa Quantity and Lost Quantity */}
                    {entryIsSafa && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-2">
                        <div className="grid gap-1.5">
                          <Label className="text-xs font-medium">Quantity</Label>
                          <Input
                            type="number"
                            min={1}
                            value={editor.quantity ?? 1}
                            onChange={(e) => updateItemEditor(entry.id, { quantity: Math.max(1, Number(e.target.value) || 1) })}
                          />
                        </div>
                        <div className="grid gap-1.5">
                          <Label className="text-xs font-medium">Lost Safa</Label>
                          <Input
                            type="number"
                            min={0}
                            max={entryQty}
                            value={editor.lostQuantity ?? 0}
                            onChange={(e) => updateItemEditor(entry.id, { lostQuantity: Math.max(0, Math.min(entryQty, Number(e.target.value) || 0)) })}
                          />
                        </div>
                      </div>
                    )}

                    {/* Delivery and Return Cards */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-2">
                      {/* Delivery Card */}
                      <div className="grid gap-2 p-3 border border-border/70 rounded-md bg-secondary/20">
                        <Label className="font-semibold text-gold text-xs">Delivery</Label>
                        <div className="grid gap-1">
                          <Label className="text-[11px] text-muted-foreground">Date</Label>
                          <DateInput
                            value={editor.deliveryDate ?? today()}
                            onChange={(val) => updateItemEditor(entry.id, { deliveryDate: val, startDate: val })}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="grid gap-1">
                            <Label className="text-[11px] text-muted-foreground">Time</Label>
                            <Input
                              type="time"
                              value={editor.deliveryTime || "10:00"}
                              onChange={(e) => updateItemEditor(entry.id, { deliveryTime: e.target.value, deliveryTimePeriod: getTimePeriod(e.target.value) })}
                            />
                          </div>
                          <div className="grid gap-1">
                            <Label className="text-[11px] text-muted-foreground">Period</Label>
                            <Select
                              value={editor.deliveryTimePeriod || "Morning"}
                              onValueChange={(val) => updateItemEditor(entry.id, { deliveryTimePeriod: val })}
                            >
                              <SelectTrigger>
                                <SelectValue placeholder="Period" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="Morning">Morning</SelectItem>
                                <SelectItem value="Afternoon">Afternoon</SelectItem>
                                <SelectItem value="Evening">Evening</SelectItem>
                                <SelectItem value="Night">Night</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                      </div>

                      {/* Return Card */}
                      <div className="grid gap-2 p-3 border border-border/70 rounded-md bg-secondary/20">
                        <Label className="font-semibold text-gold text-xs">Return</Label>
                        <div className="grid gap-1">
                          <Label className="text-[11px] text-muted-foreground">Date</Label>
                          <DateInput
                            value={editor.endDate ?? today()}
                            onChange={(val) => updateItemEditor(entry.id, { endDate: val })}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="grid gap-1">
                            <Label className="text-[11px] text-muted-foreground">Time</Label>
                            <Input
                              type="time"
                              value={editor.endTime || "10:00"}
                              onChange={(e) => updateItemEditor(entry.id, { endTime: e.target.value, endTimePeriod: getTimePeriod(e.target.value) })}
                            />
                          </div>
                          <div className="grid gap-1">
                            <Label className="text-[11px] text-muted-foreground">Period</Label>
                            <Select
                              value={editor.endTimePeriod || "Morning"}
                              onValueChange={(val) => updateItemEditor(entry.id, { endTimePeriod: val })}
                            >
                              <SelectTrigger>
                                <SelectValue placeholder="Period" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="Morning">Morning</SelectItem>
                                <SelectItem value="Afternoon">Afternoon</SelectItem>
                                <SelectItem value="Evening">Evening</SelectItem>
                                <SelectItem value="Night">Night</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Remark */}
                    <div className="grid gap-1.5">
                      <Label className="text-xs font-medium">Remark</Label>
                      <Textarea
                        rows={2}
                        value={editor.remark ?? ""}
                        placeholder="Any special notes for this piece"
                        onChange={(e) => updateItemEditor(entry.id, { remark: e.target.value })}
                      />
                    </div>

                    {/* Actions & Status Section for each item */}
                    <div className="space-y-3 pt-3 border-t border-border">
                       <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Actions & Status</h4>
                       <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                         <div className="grid gap-2">
                           <Label>Item Ready</Label>
                           <Button
                             type="button"
                             variant={editor.remarkCompleted ? "default" : "outline"}
                             onClick={async () => {
                               if (!editor.remarkCompleted) {
                                 const name = window.prompt("Enter employee name to mark item as ready:");
                                 if (name) {
                                   const trimmed = name.trim();
                                   updateItemEditor(entry.id, { remarkCompleted: true, remarkConfirmedBy: trimmed });
                                   try {
                                     await updateRental(entry.id, { remarkCompleted: true, remarkConfirmedBy: trimmed } as any);
                                     toast.success("Item marked as ready");
                                   } catch (err) {
                                     toast.error("Failed to update status");
                                   }
                                 }
                               } else {
                                 updateItemEditor(entry.id, { remarkCompleted: false, remarkConfirmedBy: "" });
                                 try {
                                   await updateRental(entry.id, { remarkCompleted: false, remarkConfirmedBy: "" } as any);
                                 } catch (err) {}
                               }
                             }}
                             className={editor.remarkCompleted ? "bg-green-600 hover:bg-green-700 text-white" : ""}
                           >
                             {editor.remarkCompleted ? `Ready (${editor.remarkConfirmedBy})` : "Mark as Ready"}
                           </Button>
                         </div>
                         <div className="grid gap-2">
                           <Label>Dryclean Done</Label>
                           <Button
                             type="button"
                             variant={editor.drycleanCompleted ? "default" : "outline"}
                             onClick={async () => {
                               if (!editor.drycleanCompleted) {
                                 const name = window.prompt("Enter employee name to confirm dryclean:");
                                 if (name) {
                                   const trimmed = name.trim();
                                   updateItemEditor(entry.id, { drycleanCompleted: true, drycleanCompletedBy: trimmed });
                                   try {
                                     await updateRental(entry.id, { drycleanCompleted: true, drycleanCompletedBy: trimmed } as any);
                                     toast.success("Dryclean marked as complete");
                                   } catch (err) {
                                     toast.error("Failed to update status");
                                   }
                                 }
                               } else {
                                 updateItemEditor(entry.id, { drycleanCompleted: false, drycleanCompletedBy: "" });
                                 try {
                                   await updateRental(entry.id, { drycleanCompleted: false, drycleanCompletedBy: "" } as any);
                                 } catch (err) {}
                               }
                             }}
                             className={editor.drycleanCompleted ? "bg-green-600 hover:bg-green-700 text-white" : ""}
                           >
                             {editor.drycleanCompleted ? `Cleaned (${editor.drycleanCompletedBy})` : "Mark Dryclean"}
                           </Button>
                         </div>
                         <div className="grid gap-2">
                           <Label>Admin Confirm</Label>
                           {/* This button is simplified as it was complex and tied to the main form state */}
                           <Button type="button" variant="outline" disabled>Admin Confirm</Button>
                         </div>
                       </div>
                    </div>
                  </div>
                );
              })}
              {pendingPieces.map((piece, pIndex) => {
                const pItem = piece.itemId ? getItem(piece.itemId) : undefined;
                const pIsSafa = isSafaItem(pItem);
                const pQty = pIsSafa ? Math.max(1, Number(piece.quantity) || 1) : 1;
                const pSubtotal = (Number(piece.rate) || 0) * pQty;
                return (
                  <div key={piece.tempId} className="rounded-md border border-gold/40 bg-background p-4 space-y-3 shadow-sm">
                    <div className="flex items-center justify-between border-b border-border/60 pb-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-gold uppercase tracking-wider">
                          Piece {relatedRentals.length + pIndex + 1} ({piece.itemNo || pItem?.customId || "New"})
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-gold/15 text-gold border border-gold/30">
                          New
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-semibold text-foreground">
                          {formatCurrencyINR(pSubtotal)}
                        </span>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-destructive hover:bg-destructive/10 hover:text-destructive"
                          title="Remove this piece"
                          onClick={() => removePendingPiece(piece.tempId)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 mb-2">
                      <div className="grid gap-1.5 sm:col-span-5 min-w-0">
                        <div className="flex items-center justify-between">
                          <Label className="text-xs font-medium">Select Piece</Label>
                          <button
                            type="button"
                            onClick={() => setAddInventoryOpen(true)}
                            className="text-[11px] text-gold hover:underline inline-flex items-center gap-1"
                          >
                            <Plus className="h-3 w-3" /> New inventory item
                          </button>
                        </div>
                        <Select
                          value={piece.itemId}
                          onValueChange={(selectedItemId) => {
                            const selectedItem = items.find((i) => i.id === selectedItemId || i.customId === selectedItemId);
                            updatePendingPiece(piece.tempId, {
                              itemId: selectedItem?.id || selectedItemId,
                              itemNo: selectedItem?.customId || selectedItem?.id || "",
                              rate: selectedItem?.pricePerDay ?? 0,
                              quantity: isSafaItem(selectedItem) ? Math.max(1, Number(piece.quantity) || 1) : 1,
                            });
                          }}
                        >
                          <SelectTrigger className="[&>span]:truncate h-10">
                            <SelectValue placeholder="Choose a piece..." />
                          </SelectTrigger>
                          <SelectContent>
                            {items.map((i) => (
                              <SelectItem key={i.id} value={i.id}>
                                ({i.customId || i.id}) {i.name} - {formatCurrencyINR(i.pricePerDay)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="grid gap-1.5 sm:col-span-4 min-w-0">
                        <div className="flex items-center justify-between">
                          <Label className="text-xs font-medium">Item No</Label>
                          {(() => {
                            const trimmed = piece.itemNo.trim();
                            if (!trimmed) return null;
                            const matched = items.find((i) => String(i.customId || '').toLowerCase() === trimmed.toLowerCase() || String(i.id || '').toLowerCase() === trimmed.toLowerCase());
                            if (matched) {
                              return (
                                <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                                  ✓ {matched.name}
                                </span>
                              );
                            }
                            return (
                              <span className="text-xs font-semibold text-red-600 dark:text-red-400 flex items-center gap-1">
                                ✕ Not in inventory
                              </span>
                            );
                          })()}
                        </div>
                        <Input
                          className="h-10"
                          value={piece.itemNo}
                          placeholder="Item No (e.g. 2990)"
                          onChange={(e) => {
                            const itemNo = e.target.value;
                            const trimmed = itemNo.trim();
                            const found = trimmed ? items.find((i) => String(i.customId || '').toLowerCase() === trimmed.toLowerCase() || String(i.id || '').toLowerCase() === trimmed.toLowerCase()) : undefined;
                            if (found) {
                              updatePendingPiece(piece.tempId, {
                                itemNo,
                                itemId: found.id,
                                rate: found.pricePerDay ?? 0,
                                quantity: isSafaItem(found) ? Math.max(1, Number(piece.quantity) || 1) : 1,
                              });
                            } else {
                              updatePendingPiece(piece.tempId, { itemNo, itemId: "", rate: 0 });
                            }
                          }}
                        />
                      </div>

                      <div className="grid gap-1.5 sm:col-span-3 min-w-0">
                        <Label className="text-xs font-medium">Rate (INR)</Label>
                        <Input
                          className="h-10"
                          type="number"
                          min={0}
                          value={piece.rate}
                          onChange={(e) => updatePendingPiece(piece.tempId, { rate: Number(e.target.value) })}
                        />
                      </div>
                    </div>

                    {pIsSafa && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-2">
                        <div className="grid gap-1.5">
                          <Label className="text-xs font-medium">Quantity</Label>
                          <Input
                            type="number"
                            min={1}
                            value={piece.quantity}
                            onChange={(e) => updatePendingPiece(piece.tempId, { quantity: Math.max(1, Number(e.target.value) || 1) })}
                          />
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-2">
                      <div className="grid gap-2 p-3 border border-border/70 rounded-md bg-secondary/20">
                        <Label className="font-semibold text-gold text-xs">Delivery</Label>
                        <div className="grid gap-1">
                          <Label className="text-[11px] text-muted-foreground">Date</Label>
                          <DateInput
                            value={piece.deliveryDate}
                            onChange={(val) => updatePendingPiece(piece.tempId, { deliveryDate: val })}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="grid gap-1">
                            <Label className="text-[11px] text-muted-foreground">Time</Label>
                            <Input
                              type="time"
                              value={piece.deliveryTime || "10:00"}
                              onChange={(e) => updatePendingPiece(piece.tempId, { deliveryTime: e.target.value, deliveryTimePeriod: getTimePeriod(e.target.value) })}
                            />
                          </div>
                          <div className="grid gap-1">
                            <Label className="text-[11px] text-muted-foreground">Period</Label>
                            <Select
                              value={piece.deliveryTimePeriod || "Morning"}
                              onValueChange={(val) => updatePendingPiece(piece.tempId, { deliveryTimePeriod: val })}
                            >
                              <SelectTrigger>
                                <SelectValue placeholder="Period" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="Morning">Morning</SelectItem>
                                <SelectItem value="Afternoon">Afternoon</SelectItem>
                                <SelectItem value="Evening">Evening</SelectItem>
                                <SelectItem value="Night">Night</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                      </div>

                      <div className="grid gap-2 p-3 border border-border/70 rounded-md bg-secondary/20">
                        <Label className="font-semibold text-gold text-xs">Return</Label>
                        <div className="grid gap-1">
                          <Label className="text-[11px] text-muted-foreground">Date</Label>
                          <DateInput
                            value={piece.endDate}
                            onChange={(val) => updatePendingPiece(piece.tempId, { endDate: val })}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="grid gap-1">
                            <Label className="text-[11px] text-muted-foreground">Time</Label>
                            <Input
                              type="time"
                              value={piece.endTime || "10:00"}
                              onChange={(e) => updatePendingPiece(piece.tempId, { endTime: e.target.value, endTimePeriod: getTimePeriod(e.target.value) })}
                            />
                          </div>
                          <div className="grid gap-1">
                            <Label className="text-[11px] text-muted-foreground">Period</Label>
                            <Select
                              value={piece.endTimePeriod || "Morning"}
                              onValueChange={(val) => updatePendingPiece(piece.tempId, { endTimePeriod: val })}
                            >
                              <SelectTrigger>
                                <SelectValue placeholder="Period" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="Morning">Morning</SelectItem>
                                <SelectItem value="Afternoon">Afternoon</SelectItem>
                                <SelectItem value="Evening">Evening</SelectItem>
                                <SelectItem value="Night">Night</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="grid gap-1.5">
                      <Label className="text-xs font-medium">Remark</Label>
                      <Textarea
                        rows={2}
                        value={piece.remark}
                        placeholder="Any special notes for this piece"
                        onChange={(e) => updatePendingPiece(piece.tempId, { remark: e.target.value })}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Security Refund Section - visible only when all items are returned */}
          {form.status === 'returned' && (
            <div className="space-y-4 rounded-lg border border-amber-500/30 bg-amber-500/5 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-600 border-b border-amber-500/20 pb-2">Security Refund</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="grid gap-2 sm:col-span-1">
                  <div className="flex justify-between items-center">
                    <Label htmlFor="securityRefundAmount">Amount to Refund (INR) / रिफंड राशि</Label>
                    <span className="text-[10px] text-muted-foreground font-mono">Max: {formatCurrencyINR(aggSecurity)}</span>
                  </div>
                  <Input
                    id="securityRefundAmount"
                    type="number"
                    min={0}
                    value={securityRefundInput}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => {
                      const rawVal = e.target.value;
                      setSecurityRefundInput(rawVal);
                      const numVal = parseFloat(rawVal);
                      if (!isNaN(numVal) && numVal >= 0 && numVal <= aggSecurity) {
                        const deduction = Math.max(0, aggSecurity - numVal);
                        setForm((c) => ({ ...c, securityRefundDeduction: deduction }));
                      }
                    }}
                    className={isRefundOverMax ? "border-destructive text-destructive focus-visible:ring-destructive font-semibold" : ""}
                  />
                  {isRefundOverMax && (
                    <p className="text-[11px] text-destructive font-medium leading-tight">
                      ❌ Amount is not correct! Refund cannot exceed total security deposit ({formatCurrencyINR(aggSecurity)}).
                    </p>
                  )}
                  {isRefundNegative && (
                    <p className="text-[11px] text-destructive font-medium leading-tight">
                      ❌ Amount is not correct! Refund cannot be negative.
                    </p>
                  )}
                  {!isRefundInvalid && !isNaN(refundInputNumber) && refundInputNumber < aggSecurity && (
                    <p className="text-[11px] text-amber-700 font-medium">
                      Damage Deduction: {formatCurrencyINR(aggSecurity - refundInputNumber)}
                    </p>
                  )}
                </div>
                <div className="grid gap-2 sm:col-span-2">
                  <Label htmlFor="securityRefundNote">Deduction Reason / Notes (रिमार्क / कटौती का कारण - Optional)</Label>
                  <Textarea
                    id="securityRefundNote"
                    value={form.securityRefundNote}
                    onChange={(e) => setForm(c => ({ ...c, securityRefundNote: e.target.value }))}
                    placeholder="Reason for deduction (Optional). Refund amount should be entered in left box..."
                    rows={2}
                    className={isNoteNumericOverMax ? "border-destructive text-destructive focus-visible:ring-destructive" : ""}
                  />
                  {isNoteNumericOverMax && (
                    <p className="text-[11px] text-destructive font-medium leading-tight">
                      ❌ The amount is not correct! You entered ₹{noteNum.toLocaleString('en-IN')}, which exceeds total security deposit ({formatCurrencyINR(aggSecurity)}). Please enter the refund amount in the "Amount to Refund" box on the left.
                    </p>
                  )}
                </div>
              </div>
              <Button
                type="button"
                disabled={isRefundInvalid || aggFinalDue > 0 || loading}
                className={(isRefundOverMax || isNoteNumericOverMax) ? "opacity-50 cursor-not-allowed" : ""}
                onClick={async () => {
                  if (isNoteNumericOverMax) {
                    toast.error("The amount is not correct! Please enter the refund amount in 'Amount to Refund' box, not in notes.");
                    return;
                  }

                  const refundAmount = parseFloat(securityRefundInput);
                  if (isNaN(refundAmount) || refundAmount < 0) {
                    toast.error("The amount is not correct! Please enter a valid refund amount.");
                    return;
                  }

                  if (refundAmount > aggSecurity) {
                    toast.error("The amount is not correct! Cannot refund more than security deposit.", {
                      description: `Maximum refundable amount is ${formatCurrencyINR(aggSecurity)}. You entered ${formatCurrencyINR(refundAmount)}.`,
                    });
                    return;
                  }

                  const totalSecurity = aggSecurity;
                  const deduction = Math.max(0, totalSecurity - refundAmount);
                  const finalRefund = refundAmount;

                  if (aggFinalDue > 0) {
                    toast.error("Cannot refund security deposit.", {
                      description: `There is still a balance of ${formatCurrencyINR(aggFinalDue)} due on the bill. Please clear the rental balance first.`,
                    });
                    return;
                  }

                  if (!window.confirm(`This will finalize the security refund.\n\nTotal Security: ${formatCurrencyINR(totalSecurity)}\nDeduction for damages: ${formatCurrencyINR(deduction)}\nFinal Amount to Refund: ${formatCurrencyINR(finalRefund)}\n\nThis action will mark security as returned. Continue?`)) {
                    return;
                  }

                  setLoading(true);
                  try {
                    // Update the bill representative — the piece that actually holds the
                    // security deposit (not relatedRentals[0], which is the newest piece).
                    const mainRental = billRental;
                    await updateRental(mainRental.id, {
                      securityReturned: true,
                      securityReturnedAt: new Date().toISOString(),
                      securityRefundNote: form.securityRefundNote,
                      securityRefundDeduction: deduction,
                    } as any);
                    toast.success("Security deposit refund processed successfully.");
                    setOpen(false); // Close dialog on success
                  } catch (err) {
                    toast.error("Failed to process security refund.");
                  } finally {
                    setLoading(false);
                  }
                }}
              >Process Security Refund</Button>
            </div>
          )}

          {/* Actions & Status Section */}

          {/* Notes Section */}
          <div className="space-y-4 rounded-lg border border-border bg-secondary/10 p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground border-b border-border pb-2">Notes</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label htmlFor="remark">Remark</Label>
                <Textarea
                  id="remark"
                  value={form.remark}
                  onChange={(e) => setForm((c) => ({ ...c, remark: e.target.value }))}
                  placeholder="Any special notes"
                  rows={3}
                />
              </div>
            </div>
            <div className="grid gap-4 mt-2">
              <div className="grid gap-2 sm:max-w-xs">
                <Label htmlFor="signature">Owner Signature</Label>
                <div className="grid gap-2 rounded-md border border-border bg-background p-3">
                  {form.signature ? (
                    <img
                      src={form.signature}
                      alt="Owner signature"
                      className="h-20 w-full object-contain border border-border rounded-sm"
                    />
                  ) : (
                    <p className="text-xs text-muted-foreground mb-1">
                      Upload an image of the owner signature.
                    </p>
                  )}
                  <Input
                    id="signature"
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleSignatureUpload(e.target.files?.[0])}
                    className="text-xs"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Summary Footer */}
          <div className="space-y-4 rounded-lg border border-gold/20 bg-gold/5 p-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="flex-1">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-gold border-b border-gold/20 pb-2">Bill Summary</h3>
                <div className="mt-3 space-y-1 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Total Rent:</span>
                    <span className="font-semibold">{formatCurrencyINR(aggSubtotal)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Security Deposit:</span>
                    <span className="font-semibold">{formatCurrencyINR(aggSecurity)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Discount:</span>
                    <span className="font-semibold text-emerald-600">-{formatCurrencyINR(aggDiscount)}</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-border/50 pt-1 mt-1">
                    <span className="text-muted-foreground">Total Bill:</span>
                    <span className="font-semibold">{formatCurrencyINR(aggTotal)}</span>
                  </div>
                  {(form.payments || []).length > 0 && (
                    <div className="border-t border-border/50 mt-2 pt-2 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                          Payments Received ({(form.payments || []).length})
                        </span>
                        {form.status !== 'cancelled' && (
                          <span className="text-[10px] text-muted-foreground italic">
                            Edit / Delete enabled
                          </span>
                        )}
                      </div>
                      {(form.payments || []).map((p: { date: string; amount: number }, i: number) => {
                        const isEditing = editingPaymentIdx === i;
                        return (
                          <div
                            key={i}
                            className={`rounded p-1.5 transition-colors ${
                              isEditing
                                ? "bg-background border border-emerald-300 shadow-sm"
                                : "hover:bg-gold/10"
                            }`}
                          >
                            {isEditing ? (
                              <div className="space-y-2 py-1">
                                <div className="flex items-center justify-between text-xs font-bold text-foreground">
                                  <span>Edit Payment #{i + 1}</span>
                                  <button
                                    type="button"
                                    onClick={cancelEditPayment}
                                    className="text-muted-foreground hover:text-foreground"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                  <div>
                                    <label className="text-[10px] text-muted-foreground font-medium block">Amount (₹)</label>
                                    <Input
                                      type="number"
                                      min="1"
                                      step="1"
                                      value={editPaymentAmount}
                                      onChange={(e) => setEditPaymentAmount(e.target.value)}
                                      className="h-7 text-xs bg-background"
                                      disabled={updatingPayment}
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[10px] text-muted-foreground font-medium block">Date</label>
                                    <Input
                                      type="date"
                                      value={editPaymentDate}
                                      onChange={(e) => setEditPaymentDate(e.target.value)}
                                      className="h-7 text-xs bg-background"
                                      disabled={updatingPayment}
                                    />
                                  </div>
                                </div>
                                <div className="flex justify-end gap-1.5 pt-1">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={cancelEditPayment}
                                    disabled={updatingPayment}
                                    className="h-6 px-2 text-[11px]"
                                  >
                                    Cancel
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={() => handleSavePaymentEdit(i)}
                                    disabled={updatingPayment || !editPaymentAmount}
                                    className="h-6 px-2.5 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
                                  >
                                    {updatingPayment ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Check className="w-3 h-3" />
                                    )}
                                    Save
                                  </Button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-center justify-between text-xs group">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-muted-foreground">Paid on {formatDate(p.date)}:</span>
                                  <span className="font-semibold text-emerald-600">-{formatCurrencyINR(p.amount)}</span>
                                </div>
                                {form.status !== "cancelled" && (
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      title="Payment edit karein"
                                      onClick={() => startEditPayment(i, p)}
                                      disabled={updatingPayment}
                                      className="p-1 hover:bg-secondary text-muted-foreground hover:text-foreground rounded transition-colors"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      title="Payment delete karein"
                                      onClick={() => handleDeletePayment(i)}
                                      disabled={updatingPayment}
                                      className="p-1 hover:bg-destructive/10 text-muted-foreground hover:text-destructive rounded transition-colors"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <div className="flex items-center justify-between bg-red-500/10 px-2 py-1.5 rounded border border-red-500/20 mt-2">
                    <span className="text-red-600 font-semibold">Balance Due:</span>
                    <span className="font-bold text-red-600 text-lg">{formatCurrencyINR(aggFinalDue)}</span>
                  </div>
                  {aggSecurityRefundDue > 0 && (
                    <div className="flex items-center justify-between pt-1 border-t border-border/50 mt-2">
                      <span className="text-muted-foreground">Security Refund Due:</span>
                      <span className="font-semibold text-amber-600">{formatCurrencyINR(aggSecurityRefundDue)}</span>
                    </div>
                  )}
                </div>

                {/* ── Quick Payment Collection ── */}
                {form.status !== 'cancelled' && (
                  <div className="mt-3 border border-emerald-500/30 rounded-lg bg-emerald-500/5 p-3 space-y-2">
                    <div className="flex items-center gap-1.5">
                      <IndianRupee className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="text-xs font-bold text-emerald-700 uppercase tracking-wide">Payment Jama Karein</span>
                      {aggFinalDue > 0 ? (
                        <span className="ml-auto text-[10px] font-semibold text-red-600 bg-red-50 border border-red-200 rounded px-1.5 py-0.5">
                          Baaki: {formatCurrencyINR(aggFinalDue)}
                        </span>
                      ) : (
                        <span className="ml-auto text-[10px] font-semibold text-emerald-700 bg-emerald-100/80 border border-emerald-300 rounded px-1.5 py-0.5">
                          Bill Cleared (0 Baaki)
                        </span>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <IndianRupee className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground" />
                        <Input
                          ref={quickPayInputRef}
                          id={`quick-pay-${rental.billNo || rental.id}`}
                          type="number"
                          min="1"
                          step="1"
                          placeholder={aggFinalDue > 0 ? `Amount (max ${aggFinalDue})` : "Nayi payment amount"}
                          value={quickPayAmount}
                          onChange={(e) => setQuickPayAmount(e.target.value)}
                          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleQuickPayment(); } }}
                          className="pl-7 h-8 text-sm"
                          disabled={collectingPayment}
                        />
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white gap-1 shrink-0 px-3"
                        onClick={handleQuickPayment}
                        disabled={collectingPayment || !quickPayAmount}
                      >
                        {collectingPayment
                          ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          : <PlusCircle className="w-3.5 h-3.5" />}
                        {collectingPayment ? "Saving..." : "Jama Karo"}
                      </Button>
                    </div>
                  </div>
                )}
                {form.status !== 'cancelled' && aggFinalDue <= 0 && (form.payments || []).length > 0 && (
                  <div className="mt-2 flex items-center gap-1.5 text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 text-xs font-semibold">
                    <IndianRupee className="w-3.5 h-3.5" /> Bill puri tarah clear ho chuka hai! ✓
                  </div>
                )}
                {form.status === 'cancelled' && (
                  <div className="mt-3 flex items-center gap-1.5 text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 text-xs font-semibold">
                    <Ban className="w-3.5 h-3.5" /> Yeh order cancel ho chuka hai. Refund & Charges calculate ho chuke hain.
                  </div>
                )}
              </div>
              <div className="sm:w-64 sm:text-right space-y-3">
                <p className="text-[11px] text-muted-foreground leading-tight">
                  {invoiceNote}
                </p>
                <div className="flex flex-wrap justify-end gap-1.5">
                  <Button type="button" variant="outline" size="sm" className="h-7 text-xs px-2" onClick={shareOnWhatsApp}>WA</Button>
                  <Button type="button" variant="outline" size="sm" className="h-7 text-xs px-2" onClick={printInvoice}>Print</Button>
                  <Button type="button" variant="outline" size="sm" className="h-7 text-xs px-2" onClick={downloadBill}>PDF</Button>
                </div>
              </div>
            </div>
          </div>

          {form.status === "cancelled" ? (
            <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-4 py-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div>
                <p className="text-[10px] uppercase tracking-[0.25em] text-rose-600 font-semibold">
                  Cancelled Order Ledger
                </p>
                <div className="flex items-center gap-3 mt-1">
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-600 text-white">
                    Order Cancelled
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                    Refund: {formatCurrencyINR((mainBillRental as any).refundAmount ?? Math.max(0, aggPaid - ((mainBillRental as any).cancellationCharge || 0)))}
                  </span>
                </div>
                <div className="text-[11px] text-muted-foreground mt-1.5 space-y-0.5">
                  <p>Advance Received: {formatCurrencyINR(aggPaid)}</p>
                  <p>Cancellation Charge: -{formatCurrencyINR((mainBillRental as any).cancellationCharge || 0)}</p>
                  <p>Refund Status: {(mainBillRental as any).refundPaid ? "✅ Paid to Customer" : "⏳ Pending Refund"}</p>
                </div>
              </div>
              <div className="text-right text-xs">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCancelDialogOpen(true)}
                  className="h-8 text-xs border-rose-500/40 text-rose-500 hover:bg-rose-500/10"
                >
                  <Ban className="h-3.5 w-3.5 mr-1" />
                  Edit Cancellation Fee
                </Button>
              </div>
            </div>
          ) : (
            <div className="rounded-md border border-border bg-secondary/40 px-4 py-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div>
                <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                  Computed total (Bill)
                </p>
                <div className="flex items-center gap-3 mt-0.5">
                  <p className="font-display text-2xl text-gold">
                    {formatCurrencyINR(aggTotal)}
                  </p>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-red-500/10 text-red-500 border border-red-500/20">
                    Balance: {formatCurrencyINR(aggFinalDue)}
                  </span>
                </div>
                <div className="text-[11px] text-muted-foreground mt-1 space-y-0.5">
                  <p>{relatedRentals.length} piece(s)</p>
                  <p>Security refund: {formatCurrencyINR(aggSecurityRefundDue)}</p>
                  {form.securityReturned ? <p className="text-emerald-600">Security clear</p> : null}
                </div>
              </div>
              <div className="text-right text-xs text-muted-foreground">
                Total Rent: {formatCurrencyINR(aggSubtotal)}
                <br />
                Total Bill: {formatCurrencyINR(aggTotal)}
              </div>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              className="bg-gold text-gold-foreground hover:bg-gold/90"
              disabled={loading || disabled}
            >
              {loading ? "Updating..." : "Update Rental"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    {/* Dialog to create a new inventory piece */}
    <AddPieceDialog
      open={addInventoryOpen}
      onOpenChange={setAddInventoryOpen}
    />

    {/* Dialog to add another piece to the current bill */}
    {/* Dialog to cancel the rental order or a specific piece */}
    <CancelOrderDialog
      rental={mainBillRental}
      targetPieceId={selectedCancelPiece?.id}
      open={cancelDialogOpen}
      onOpenChange={(isOpen) => {
        setCancelDialogOpen(isOpen);
        if (!isOpen) setSelectedCancelPiece(null);
      }}
      onCancelled={() => {
        setCancelDialogOpen(false);
        setSelectedCancelPiece(null);
        setOpen(false);
        onUpdated?.({ ...mainBillRental });
      }}
    />
    </>
  );
}
