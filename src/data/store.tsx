import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  itemsApi,
  customersApi,
  rentalsApi,
  type Item,
  type Customer,
  type Rental,
} from "@/lib/api";

// Fallback image for items without image
const FALLBACK_IMG =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 300 400'><rect width='300' height='400' fill='%23eee'/><text x='150' y='200' text-anchor='middle' font-family='serif' font-size='28' fill='%23999'>Velvet Vault</text></svg>`,
  );

interface StoreState {
  items: Item[];
  customers: Customer[];
  rentals: Rental[];
  loading: boolean;
  itemsLoading: boolean;
  customersLoading: boolean;
  rentalsLoading: boolean;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  ensureItems: (options?: { images?: boolean; force?: boolean }) => Promise<void>;
  ensureCustomers: (options?: { force?: boolean }) => Promise<void>;
  ensureRentals: (options?: { force?: boolean }) => Promise<void>;
  addItem: (item: Omit<Item, "_id" | "id" | "customId" | "timesRented" | "createdAt" | "updatedAt">) => Promise<Item>;
  uploadExcel: (file: File) => Promise<{ message: string; items: { id: string; name: string }[]; errors?: string[] }>;
  deleteItem: (id: string) => Promise<void>;
  addCustomer: (
    customer: Omit<Customer, "_id" | "id" | "customId" | "totalSpent" | "rentals" | "joined" | "createdAt" | "updatedAt">,
  ) => Promise<Customer>;
  addRental: (rental: any) => Promise<Rental>;
  updateCustomer: (id: string, data: Partial<Customer>) => Promise<Customer>;
  deleteCustomer: (id: string) => Promise<void>;
  deleteRental: (id: string, billNo?: string) => Promise<void>;
  cancelRental: (
    id: string,
    data: {
      cancellationCharge?: number;
      cancellationReason?: string;
      refundPaid?: boolean;
      cancelEntireBill?: boolean;
    }
  ) => Promise<{
    message: string;
    billNo: string;
    cancellationCharge: number;
    totalPaid: number;
    refundAmount: number;
    refundPaid: boolean;
    cancelledCount: number;
  }>;
  updateRental: (id: string, data: Partial<Rental>) => Promise<Rental>;
  updateItem: (id: string, data: Partial<Item>) => Promise<Item>;
  getItem: (id: string) => Item | undefined;
  getCustomer: (id: string) => Customer | undefined;
  refreshData: () => Promise<void>;
}

const StoreContext = createContext<StoreState | null>(null);

// Transform backend data to match frontend interface
function transformItem(item: any): Item {
  return {
    ...item,
    id: item.customId,
    image: item.image || FALLBACK_IMG,
    quantity: Number(item.quantity) || 1,
  };
}

function transformCustomer(customer: any): Customer {
  return {
    ...customer,
    id: customer.customId,
  };
}

function formatDateTime(value: string | Date | undefined) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toISOString();
}

function transformRental(rental: any): Rental {
  const itemId =
    rental.itemId ||
    rental.item?.customId ||
    (typeof rental.item === "string" ? rental.item : "");
  const customerId =
    rental.customerId ||
    rental.customer?.customId ||
    (typeof rental.customer === "string" ? rental.customer : "");

  return {
    ...rental,
    id: rental.customId,
    itemId,
    customerId,
    payments: Array.isArray(rental.payments)
      ? rental.payments.map((p: any) => ({
          amount: Number(p.amount) || 0,
          date: formatDateTime(p.date),
        }))
      : [],
    rate: Number(rental.rate) || Number(rental.total) + Number(rental.discount || 0) || 0,
    quantity: Number(rental.quantity) || 1,
    lostQuantity: Number(rental.lostQuantity) || 0,
    deliveryDate: formatDateTime(rental.deliveryDate),
    deliveryTime: rental.deliveryTime || "10:00",
    deliveryTimePeriod: rental.deliveryTimePeriod || "",
    startDate: formatDateTime(rental.startDate || rental.deliveryDate),
    endDate: formatDateTime(rental.endDate),
    endTime: rental.endTime || "10:00",
    endTimePeriod: rental.endTimePeriod || "",
    billMakingDate: formatDateTime(rental.billMakingDate || rental.createdAt),
    createdAt: formatDateTime(rental.createdAt),
  };
}

function getAuthSignature(): string {
  if (typeof window === "undefined" || !window.localStorage) return "";
  const role = (localStorage.getItem("user_role") || "").trim().toLowerCase();
  if (!role) return "";
  const name = (localStorage.getItem("user_name") || "").trim();
  const token = (localStorage.getItem("auth_token") || "").trim();
  return `${role}|${name}|${token}`;
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [rentals, setRentals] = useState<Rental[]>([]);
  const [itemsLoading, setItemsLoading] = useState(false);
  const [customersLoading, setCustomersLoading] = useState(false);
  const [rentalsLoading, setRentalsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const authSigRef = useRef<string>(getAuthSignature());
  const imagesCacheRef = useRef<Map<string, string>>(new Map());

  const itemsLoadedRef = useRef(false);
  const itemsImagesLoadedRef = useRef(false);
  const customersLoadedRef = useRef(false);
  const rentalsLoadedRef = useRef(false);

  const itemsInFlightRef = useRef<Promise<void> | null>(null);
  const itemsQueuedRef = useRef<{ images: boolean } | null>(null);

  const customersInFlightRef = useRef<Promise<void> | null>(null);
  const customersQueuedRef = useRef(false);

  const rentalsInFlightRef = useRef<Promise<void> | null>(null);
  const rentalsQueuedRef = useRef(false);

  const resetAllState = useCallback(() => {
    itemsLoadedRef.current = false;
    itemsImagesLoadedRef.current = false;
    customersLoadedRef.current = false;
    rentalsLoadedRef.current = false;
    itemsQueuedRef.current = null;
    customersQueuedRef.current = false;
    rentalsQueuedRef.current = false;
    imagesCacheRef.current = new Map();
    setItems([]);
    setCustomers([]);
    setRentals([]);
    setSearchQuery("");
    setItemsLoading(false);
    setCustomersLoading(false);
    setRentalsLoading(false);
  }, []);

  const syncAuthSignature = useCallback(() => {
    const sig = getAuthSignature();
    if (sig !== authSigRef.current) {
      authSigRef.current = sig;
      resetAllState();
    }
    return sig;
  }, [resetAllState]);

  useEffect(() => {
    syncAuthSignature();
    window.addEventListener("popstate", syncAuthSignature);
    window.addEventListener("storage", syncAuthSignature);
    return () => {
      window.removeEventListener("popstate", syncAuthSignature);
      window.removeEventListener("storage", syncAuthSignature);
    };
  }, [syncAuthSignature]);

  const ensureItems = useCallback(async (options?: { images?: boolean; force?: boolean }) => {
    const needImages = Boolean(options?.images);
    const force = Boolean(options?.force);
    const sigAtStart = syncAuthSignature();
    if (!sigAtStart) return;

    if (!force) {
      if (needImages && itemsLoadedRef.current && itemsImagesLoadedRef.current) return;
      if (!needImages && itemsLoadedRef.current) return;
    }

    if (itemsInFlightRef.current) {
      if (force || (needImages && !itemsImagesLoadedRef.current)) {
        const prev = itemsQueuedRef.current;
        itemsQueuedRef.current = { images: Boolean(prev?.images || needImages) };
      }
      return itemsInFlightRef.current;
    }

    const run = (async () => {
      let nextNeedImages = needImages;
      let nextForce = force;
      try {
        // eslint-disable-next-line no-constant-condition
        while (true) {
          itemsQueuedRef.current = null;
          const activeSig = getAuthSignature();
          if (!activeSig) break;

          setItemsLoading(true);
          if (nextNeedImages && itemsLoadedRef.current && !nextForce && !itemsImagesLoadedRef.current) {
            const imageMap = await itemsApi.getImages();
            if (getAuthSignature() !== activeSig) break;
            for (const entry of imageMap) {
              imagesCacheRef.current.set(String(entry.customId), entry.image);
            }
            itemsImagesLoadedRef.current = true;
            setItems((prev) =>
              prev.map((item) => {
                const img = imagesCacheRef.current.get(item.id);
                return img ? { ...item, image: img } : item;
              }),
            );
          } else if (nextNeedImages) {
            const itemsData = await itemsApi.getAll();
            if (getAuthSignature() !== activeSig) break;
            for (const it of itemsData) {
              if (it.image) imagesCacheRef.current.set(String(it.customId), it.image);
            }
            itemsLoadedRef.current = true;
            itemsImagesLoadedRef.current = true;
            setItems(itemsData.map(transformItem));
          } else {
            const itemsData = await itemsApi.getMeta();
            if (getAuthSignature() !== activeSig) break;
            itemsLoadedRef.current = true;
            setItems(
              itemsData.map((it) =>
                transformItem({
                  ...it,
                  image: imagesCacheRef.current.get(String(it.customId)) || it.image || "",
                }),
              ),
            );
          }

          const queued = itemsQueuedRef.current as { images: boolean } | null;
          if (!queued) break;
          nextNeedImages = queued.images;
          nextForce = true;
        }
      } catch (error) {
        console.error("[store] Failed to fetch items:", error);
      } finally {
        itemsQueuedRef.current = null;
        setItemsLoading(false);
        itemsInFlightRef.current = null;
      }
    })();

    itemsInFlightRef.current = run;
    return run;
  }, [syncAuthSignature]);

  const ensureCustomers = useCallback(async (options?: { force?: boolean }) => {
    const force = Boolean(options?.force);
    const sigAtStart = syncAuthSignature();
    if (!sigAtStart) return;

    if (!force && customersLoadedRef.current) return;

    if (customersInFlightRef.current) {
      if (force) customersQueuedRef.current = true;
      return customersInFlightRef.current;
    }

    const run = (async () => {
      try {
        do {
          customersQueuedRef.current = false;
          const activeSig = getAuthSignature();
          if (!activeSig) break;
          setCustomersLoading(true);
          const customersData = await customersApi.getAll();
          if (getAuthSignature() !== activeSig) break;
          customersLoadedRef.current = true;
          setCustomers(customersData.map(transformCustomer));
        } while (customersQueuedRef.current);
      } catch (error) {
        console.error("[store] Failed to fetch customers:", error);
      } finally {
        customersQueuedRef.current = false;
        setCustomersLoading(false);
        customersInFlightRef.current = null;
      }
    })();

    customersInFlightRef.current = run;
    return run;
  }, [syncAuthSignature]);

  const ensureRentals = useCallback(async (options?: { force?: boolean }) => {
    const force = Boolean(options?.force);
    const sigAtStart = syncAuthSignature();
    if (!sigAtStart) return;

    if (!force && rentalsLoadedRef.current) return;

    if (rentalsInFlightRef.current) {
      if (force) rentalsQueuedRef.current = true;
      return rentalsInFlightRef.current;
    }

    const run = (async () => {
      try {
        do {
          rentalsQueuedRef.current = false;
          const activeSig = getAuthSignature();
          if (!activeSig) break;
          setRentalsLoading(true);
          const rentalsData = await rentalsApi.getAll();
          if (getAuthSignature() !== activeSig) break;
          rentalsLoadedRef.current = true;
          setRentals(rentalsData.map(transformRental));
        } while (rentalsQueuedRef.current);
      } catch (error) {
        console.error("[store] Failed to fetch rentals:", error);
      } finally {
        rentalsQueuedRef.current = false;
        setRentalsLoading(false);
        rentalsInFlightRef.current = null;
      }
    })();

    rentalsInFlightRef.current = run;
    return run;
  }, [syncAuthSignature]);

  const refreshData = useCallback(async () => {
    await Promise.all([
      ensureItems({ images: itemsImagesLoadedRef.current, force: true }),
      ensureCustomers({ force: true }),
      ensureRentals({ force: true }),
    ]);
  }, [ensureItems, ensureCustomers, ensureRentals]);

  const itemsById = useMemo(() => {
    const map = new Map<string, Item>();
    for (const r of rentals) {
      const raw = (r as any)?.item;
      if (raw && typeof raw === "object" && raw.customId && !map.has(raw.customId)) {
        map.set(raw.customId, transformItem({ ...raw, image: imagesCacheRef.current.get(raw.customId) || raw.image || "" }));
      }
    }
    for (const item of items) map.set(item.id, item);
    return map;
  }, [items, rentals]);

  const customersById = useMemo(() => {
    const map = new Map<string, Customer>();
    for (const r of rentals) {
      const raw = (r as any)?.customer;
      if (raw && typeof raw === "object" && raw.customId && !map.has(raw.customId)) {
        map.set(raw.customId, transformCustomer(raw));
      }
    }
    for (const customer of customers) map.set(customer.id, customer);
    return map;
  }, [customers, rentals]);

  const getItem = useCallback((id: string) => itemsById.get(id), [itemsById]);
  const getCustomer = useCallback((id: string) => customersById.get(id), [customersById]);
  const handleSetSearchQuery = useCallback((query: string) => {
    setSearchQuery(query);
  }, []);

  const loading = itemsLoading || customersLoading || rentalsLoading;

  const value = useMemo<StoreState>(
    () => ({
      items,
      customers,
      rentals,
      loading,
      itemsLoading,
      customersLoading,
      rentalsLoading,
      searchQuery,
      setSearchQuery: handleSetSearchQuery,
      ensureItems,
      ensureCustomers,
      ensureRentals,
      addItem: async (data) => {
        const newItem = await itemsApi.create(data);
        const transformed = transformItem(newItem);
        if (newItem.image) imagesCacheRef.current.set(transformed.id, newItem.image);
        setItems((prev) => [transformed, ...prev]);
        return transformed;
      },
      uploadExcel: async (file) => {
        const result = await itemsApi.uploadExcel(file);
        await ensureItems({ images: true, force: true });
        return result;
      },
      deleteItem: async (id) => {
        await itemsApi.delete(id);
        imagesCacheRef.current.delete(id);
        setItems((prev) => prev.filter((item) => item.id !== id));
        setRentals((prev) => prev.filter((rental) => rental.itemId !== id));
      },
      deleteCustomer: async (id) => {
        await customersApi.delete(id);
        setCustomers((prev) => prev.filter((customer) => customer.id !== id));
      },
      addCustomer: async (data) => {
        const newCustomer = await customersApi.create(data);
        const transformed = transformCustomer(newCustomer);
        setCustomers((prev) => [transformed, ...prev]);
        return transformed;
      },
      updateCustomer: async (id, data) => {
        const updated = await customersApi.update(id, data);
        const transformed = transformCustomer(updated);
        setCustomers((prev) => prev.map((c) => (c.id === id ? transformed : c)));
        return transformed;
      },
      addRental: async (data) => {
        const newRental = await rentalsApi.create(data);
        const transformed = transformRental(newRental);
        setRentals((prev) => [transformed, ...prev]);
        Promise.all([
          ensureRentals({ force: true }),
          ensureItems({ images: false, force: true }),
          ensureCustomers({ force: true }),
        ]).catch((err) => console.error("[store] background refresh after addRental failed", err));
        return transformed;
      },
      deleteRental: async (id, billNo) => {
        await rentalsApi.delete(id, billNo);
        setRentals((prev) =>
          billNo
            ? prev.filter((rental) => rental.billNo !== billNo && rental.id !== id)
            : prev.filter((rental) => rental.id !== id),
        );
        Promise.all([
          ensureRentals({ force: true }),
          ensureItems({ images: false, force: true }),
          ensureCustomers({ force: true }),
        ]).catch((err) => console.error("[store] background refresh after deleteRental failed", err));
      },
      updateItem: async (id, data) => {
        const updated = await itemsApi.update(id, data);
        const transformed = transformItem(updated);
        if (updated.image) imagesCacheRef.current.set(transformed.id, updated.image);
        setItems((prev) => prev.map((i) => (i.id === transformed.id ? transformed : i)));
        return transformed;
      },
      updateRental: async (id, data) => {
        const updated = await rentalsApi.update(id, data);
        const transformed = transformRental(updated);
        setRentals((prev) => {
          const idx = prev.findIndex((r) => r.id === transformed.id);
          if (idx === -1) return [transformed, ...prev];
          const next = prev.slice();
          next[idx] = transformed;
          return next;
        });
        const rawItem = (updated as any)?.item;
        if (rawItem && typeof rawItem === "object" && rawItem.customId) {
          setItems((prev) =>
            prev.map((i) => {
              if (i.id !== rawItem.customId) return i;
              const preservedImage = rawItem.image || i.image;
              return transformItem({ ...i, ...rawItem, image: preservedImage });
            }),
          );
        }
        return transformed;
      },
      cancelRental: async (id, data) => {
        const res = await rentalsApi.cancel(id, data);
        await Promise.all([
          ensureRentals({ force: true }),
          ensureItems({ images: false, force: true }),
          ensureCustomers({ force: true }),
        ]);
        return res;
      },
      getItem,
      getCustomer,
      refreshData,
    }),
    [
      items,
      customers,
      rentals,
      loading,
      itemsLoading,
      customersLoading,
      rentalsLoading,
      searchQuery,
      handleSetSearchQuery,
      ensureItems,
      ensureCustomers,
      ensureRentals,
      getItem,
      getCustomer,
      refreshData,
    ],
  );

  return (
    <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
  );
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useStore must be used inside <StoreProvider>");
  return ctx;
}
