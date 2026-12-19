const paths = {
  home: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  queue: "M9 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-4M9 3h6v4H9zM8 14l3 3 5-6",
  chart: "M4 20V11m8 9V4m8 16V8",
  ip: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2c-6 5-6 15 0 20 6-5 6-15 0-20",
  phone: "M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2M10 18h4M11 5h2",
  recovery: "M12 2 3 6v5c0 5 3 8 9 11 6-3 9-6 9-11V6L12 2ZM8 12l3 3 5-6",
  resources: "M5 15V9m14 6V9M7 6h10m-5 3v7m-4 3h8M2 3h6v6H2zM16 3h6v6h-6zM2 15h6v6H2zM16 15h6v6h-6z",
  mailboxes: "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2M3 6l9 7 9-7",
  store: "M3 7h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6c0-1.5 1-2 2-2l12-2v5M21 12h-6v4h6",
  ai: "M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3",
  gift: "M2 8h20v4H2zM4 12v9h16v-9M12 8v13M12 8C0 8 5-4 12 8c12 0 7-12 0 0",
  card: "M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2M2 10h20M6 15h3",
  orders: "M5 3h14v19l-3-2-4 2-4-2-3 2ZM9 8h6m-6 4h6m-6 4h3",
  products: "M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5",
  users: "M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 21c0-8 14-8 14 0M17 4c4 1 4 7 0 8m1 4c3 1 4 3 4 5",
  tickets: "M5 4h14a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H9l-6 3v-3a3 3 0 0 1-1-3V7a3 3 0 0 1 3-3M7 9h10m-10 5h6",
  coupons: "M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4ZM14 5v2m0 4v2m0 4v2",
  blog: "M14 3H5v18h14V8zM14 3v5h5M9 12h6m-6 4h4",
  help: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2c-1 1-2 1-2 3m0 3h.01",
  audit: "M3 11a9 9 0 1 1 3 8M3 5v6h6M12 7v5l4 2",
  settings: "M3 6h3m5 0h10M3 12h10m5 0h3M3 18h3m5 0h10M6 4h5v4H6zM13 10h5v4h-5zM6 16h5v4H6z",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6",
  external: "M14 3h7v7M21 3l-11 11M9 5H4v15h15v-5",
  close: "m6 6 12 12M6 18 18 6",
  next: "m9 5 7 7-7 7",
  plus: "M5 12h14M12 5v14",
  menu: "M3 5h18M3 12h18M3 19h18",
  warning: "M11 4a1.2 1.2 0 0 1 2 0l9 15a1 1 0 0 1-1 1.5H3a1 1 0 0 1-1-1.5ZM12 9v5m0 3h.01",
  check: "m4 12 5 5L20 6",
};
export type IconName = keyof typeof paths;
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="ops-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
