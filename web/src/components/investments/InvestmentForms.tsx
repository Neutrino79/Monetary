import { useEffect, useState } from "react";
import type { Holding, Platform, AssetType } from "@/types/investments";
import { ASSET_TYPE_LABELS } from "@/types/investments";
import { useBuy, useCreateHolding, useCreatePlatform, useSell, useSetPrice } from "@/hooks/mutations";
import { ApiError } from "@/lib/api/errors";
import { Button } from "@/components/ui/Button";
import { DatePicker } from "@/components/ui/DatePicker";
import { Modal } from "@/components/ui/Dialog";
import { FormField, Input, Select, Textarea, DecimalInput } from "@/components/ui/form";
import { useToast } from "@/components/ui/Toast";
import { useFormErrors } from "@/lib/hooks/useFormErrors";
import { today } from "@/lib/utils/clock";
import { formatCurrency } from "@/lib/utils/format";
import { isValidDecimal } from "./format";

type OpenProps = { open: boolean; onOpenChange: (open: boolean) => void };

function useSubmit(onDone: () => void, setErrors: (e: Record<string, string>) => void) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  async function run(action: () => Promise<unknown>, success: string) {
    setSaving(true);
    try {
      await action();
      toast.show(success, { variant: "success" });
      onDone();
    } catch (e) {
      if (ApiError.isApiError(e) && Object.keys(e.fieldErrors).length) setErrors(e.fieldErrors);
      toast.show(e instanceof Error ? e.message : "Something went wrong.", { variant: "error" });
    } finally {
      setSaving(false);
    }
  }
  return { saving, run };
}

function Footer({ onCancel, onSubmit, saving, label }: { onCancel: () => void; onSubmit: () => void; saving: boolean; label: string }) {
  return (
    <>
      <Button variant="ghost" onClick={onCancel}>Cancel</Button>
      <Button onClick={onSubmit} disabled={saving}>{saving ? "Saving…" : label}</Button>
    </>
  );
}

export function PlatformForm({ open, onOpenChange }: OpenProps) {
  const create = useCreatePlatform();
  const [name, setName] = useState("");
  const { errors, setErrors } = useFormErrors({ name });
  const { saving, run } = useSubmit(() => onOpenChange(false), setErrors);
  useEffect(() => { if (open) { setName(""); setErrors({}); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  function submit() {
    if (!name.trim()) return setErrors({ name: "Enter a name, such as Zerodha." });
    void run(() => create.mutateAsync(name.trim()), "Platform added.");
  }
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Add a platform" size="sm" subtitle="Where your investments are held: a broker, a fund app, a gold app or the bank that holds an FD."
      footer={<Footer onCancel={() => onOpenChange(false)} onSubmit={submit} saving={saving} label="Add platform" />}>
      <FormField label="Platform name" error={errors.name} hint="A cash account with this name is created. Fund it with a normal transfer from your bank.">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Zerodha" />
      </FormField>
    </Modal>
  );
}

export function HoldingForm({ open, onOpenChange, platform }: OpenProps & { platform: Platform | null }) {
  const create = useCreateHolding();
  const [name, setName] = useState("");
  const [assetType, setAssetType] = useState<AssetType>("mutual_fund");
  const [symbol, setSymbol] = useState("");
  const { errors, setErrors } = useFormErrors({ name });
  const { saving, run } = useSubmit(() => onOpenChange(false), setErrors);
  useEffect(() => { if (open) { setName(""); setSymbol(""); setAssetType("mutual_fund"); setErrors({}); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  function submit() {
    if (!platform) return;
    if (!name.trim()) return setErrors({ name: "Enter a name, such as HDFC Index Fund." });
    void run(() => create.mutateAsync({ platformId: platform.id, name: name.trim(), assetType, symbol: symbol.trim() || undefined }), "Holding added.");
  }
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Add a holding" size="sm" subtitle={platform ? `In ${platform.name}` : undefined}
      footer={<Footer onCancel={() => onOpenChange(false)} onSubmit={submit} saving={saving} label="Add holding" />}>
      <div className="flex flex-col gap-4">
        <FormField label="Name" error={errors.name}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. HDFC Index Fund" />
        </FormField>
        <FormField label="Type">
          <Select value={assetType} onChange={(e) => setAssetType(e.target.value as AssetType)}>
            {(Object.keys(ASSET_TYPE_LABELS) as AssetType[]).map((t) => <option key={t} value={t}>{ASSET_TYPE_LABELS[t]}</option>)}
          </Select>
        </FormField>
        <FormField label="Symbol (optional)">
          <Input value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="e.g. RELIANCE" />
        </FormField>
      </div>
    </Modal>
  );
}

/** Buy or sell: units, and the total paid or received. */
export function TradeForm({ open, onOpenChange, kind, holding, cash }: OpenProps & { kind: "buy" | "sell"; holding: Holding | null; cash: number }) {
  const buy = useBuy();
  const sell = useSell();
  const [units, setUnits] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");
  const { errors, setErrors } = useFormErrors({ units, amount, date });
  const { saving, run } = useSubmit(() => onOpenChange(false), setErrors);
  useEffect(() => { if (open) { setUnits(""); setAmount(""); setDate(today()); setNote(""); setErrors({}); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const isBuy = kind === "buy";
  function submit() {
    if (!holding) return;
    const next: Record<string, string> = {};
    const money = Number(amount);
    if (!isValidDecimal(units)) next.units = "Enter the number of units (up to 6 decimals).";
    if (amount.trim() === "" || !Number.isFinite(money) || money < 0 || (isBuy && money === 0)) next.amount = isBuy ? "Enter the amount you paid." : "Enter the amount you received.";
    if (isBuy && !next.amount && money > cash) next.amount = `Only ${formatCurrency(cash, true)} is in the platform. Transfer money in first.`;
    if (!date) next.date = "Pick a date.";
    if (Object.keys(next).length) return setErrors(next);
    const trade = { units: units.trim(), amount: money, date, note: note.trim() || undefined };
    void run(() => (isBuy ? buy : sell).mutateAsync({ id: holding.id, trade }), isBuy ? "Buy recorded." : "Sale recorded.");
  }

  return (
    <Modal open={open} onOpenChange={onOpenChange} size="sm" title={`${isBuy ? "Buy" : "Sell"} ${holding?.name ?? ""}`}
      subtitle={isBuy ? `${formatCurrency(cash, true)} available in the platform` : holding ? `${holding.units} units held, oldest sold first` : undefined}
      footer={<Footer onCancel={() => onOpenChange(false)} onSubmit={submit} saving={saving} label={isBuy ? "Record buy" : "Record sale"} />}>
      <div className="flex flex-col gap-4">
        <FormField label="Units" error={errors.units}>
          <Input inputMode="decimal" autoComplete="off" value={units} onChange={(e) => setUnits(e.target.value)} placeholder="e.g. 12.345" />
        </FormField>
        <FormField label={isBuy ? "Total paid" : "Total received"} error={errors.amount} hint="All-in, including any charges.">
          <DecimalInput value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
        </FormField>
        <FormField label="Date" error={errors.date}>
          <DatePicker max={today()} value={date} onChange={setDate} />
        </FormField>
        <FormField label="Note (optional)">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
        </FormField>
      </div>
    </Modal>
  );
}

export function PriceForm({ open, onOpenChange, holding }: OpenProps & { holding: Holding | null }) {
  const setPrice = useSetPrice();
  const [price, setPriceText] = useState("");
  const [date, setDate] = useState(today());
  const { errors, setErrors } = useFormErrors({ price });
  const { saving, run } = useSubmit(() => onOpenChange(false), setErrors);
  useEffect(() => { if (open) { setPriceText(""); setDate(today()); setErrors({}); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  function submit() {
    if (!holding) return;
    if (!isValidDecimal(price)) return setErrors({ price: "Enter the price per unit (up to 6 decimals)." });
    void run(() => setPrice.mutateAsync({ id: holding.id, price: price.trim(), date }), "Price saved.");
  }
  return (
    <Modal open={open} onOpenChange={onOpenChange} size="sm" title={`Price for ${holding?.name ?? ""}`}
      subtitle={holding?.price ? `Last: ${holding.price} on ${holding.priceDate}` : "No price yet: the holding is valued at what you paid."}
      footer={<Footer onCancel={() => onOpenChange(false)} onSubmit={submit} saving={saving} label="Save price" />}>
      <div className="flex flex-col gap-4">
        <FormField label="Price per unit" error={errors.price} hint="The NAV for a fund, the quote for a stock, the rate per gram for gold.">
          <Input inputMode="decimal" autoComplete="off" value={price} onChange={(e) => setPriceText(e.target.value)} placeholder="e.g. 101.2345" />
        </FormField>
        <FormField label="As of">
          <DatePicker max={today()} value={date} onChange={setDate} />
        </FormField>
      </div>
    </Modal>
  );
}
