import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { coreAvailable } from "./core";
import { translate } from "../i18n";
export const limit = 1024 * 1024;
const bad = () => new Error(translate("lv.fileError"));
async function bounded(stream: ReadableStream<Uint8Array>) {
	const reader = stream.getReader();
	const chunks: Uint8Array<ArrayBuffer>[] = [];
	let size = 0;
	for (; ;) {
		const { value, done } = await reader.read();
		if (done) break;
		size += value.byteLength;
		if (size > limit) { await reader.cancel(); throw bad(); }
		chunks.push(new Uint8Array(value));
	}
	return new Blob(chunks);
}
export async function encodeCode(data: unknown) {
	const blob = new Blob([JSON.stringify(data)]);
	if (blob.size > limit) throw bad();
	const packed = await new Response(blob.stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer();
	let binary = "";
	for (const byte of new Uint8Array(packed)) binary += String.fromCharCode(byte);
	return "LL1:" + btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
/** WebKit requires the clipboard write itself to start during the button gesture. */
export async function copyCode(data: unknown) {
	const code = encodeCode(data);
	if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
		await navigator.clipboard.write([new ClipboardItem({ "text/plain": code.then(text => new Blob([text], { type: "text/plain" })) })]);
	} else await navigator.clipboard.writeText(await code);
}
export async function decodeCode(code: string) {
	if (code.length > limit * 1.4 || !/^LL1:[\w-]+$/.test(code)) throw bad();
	const binary = atob(code.slice(4).replaceAll("-", "+").replaceAll("_", "/"));
	const blob = new Blob([Uint8Array.from(binary, c => c.charCodeAt(0))]);
	return JSON.parse(await (await bounded(blob.stream().pipeThrough(new DecompressionStream("deflate-raw")))).text());
}
const filters = [{ name: "JSON", extensions: ["json"] }];
export const readPath = (path: string) => invoke<string>("read_level_file", { path });
export async function openNative() {
	const path = await open({ filters, multiple: false });
	return path ? JSON.parse(await readPath(path)) : null;
}
export async function readFile(file: File) {
	if (file.size > limit || !/\.json$/i.test(file.name)) throw bad();
	return JSON.parse(await file.text());
}
export async function exportFile(data: unknown, name: string) {
	const contents = JSON.stringify(data, null, 2);
	const blob = new Blob([contents], { type: "application/json" });
	if (blob.size > limit) throw bad();
	if (coreAvailable) {
		const path = await save({ filters, defaultPath: name + ".json" });
		if (path) await invoke("write_level_file", { path, contents });
	} else {
		const link = document.createElement("a");
		link.href = URL.createObjectURL(blob);
		link.download = name + ".json";
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href), 1000);
	}
}
