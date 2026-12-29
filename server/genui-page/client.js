// Stand-in for "@getpaseo/plugin/client" inside the export page.
import { useCallback } from "react";

const { token } = JSON.parse(document.getElementById("genui-data").textContent);
const waiting = new Map();
let nextId = 1;

/** Number of daemon calls the page still waits for. */
export const pendingRpcs = () => waiting.size;

globalThis.__paseoGenuiResult = (id, ok, value) => {
  const entry = waiting.get(id);
  if (!entry) return;
  waiting.delete(id);
  if (ok) entry.resolve(value);
  else entry.reject(new Error(String(value)));
};

function callRpc(name, input) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    globalThis.__paseoGenuiRpc(JSON.stringify({ token, id, name, input }));
  });
}

export const useRpc = (contract) => useCallback((input) => callRpc(contract.name, input), [contract.name]);
export const useAgent = () => null;
export const usePaseo = () => null;
export const useSettings = () => ({ status: "loading" });
export const openExternalUrl = async () => {};
