/// <reference types="@sveltejs/adapter-cloudflare" />

declare module 'cloudflare:workers' {
  export function waitUntil(work: Promise<unknown>): void;
}

declare namespace App {
  interface Error {
    message: string;
  }
}
