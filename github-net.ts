import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

const START_MARK = "# GitHub520 Host Start";
const END_MARK = "# GitHub520 Host End";

const GITHUB520_RAW = "521xueweihan/GitHub520/main/hosts";

const HOSTS_SOURCES = [
	"https://raw.hellogithub.com/hosts",
	`https://gh-proxy.org/https://raw.githubusercontent.com/${GITHUB520_RAW}`,
	`https://v4.gh-proxy.org/https://raw.githubusercontent.com/${GITHUB520_RAW}`,
	`https://v6.gh-proxy.org/https://raw.githubusercontent.com/${GITHUB520_RAW}`,
	`https://cdn.gh-proxy.org/https://raw.githubusercontent.com/${GITHUB520_RAW}`,
	"https://xget.xi-xu.me/gh/521xueweihan/GitHub520/raw/main/hosts",
	"https://cdn.jsdelivr.net/gh/521xueweihan/GitHub520@main/hosts",
];

const ENTRY_PATTERN = /^\s*\d{1,3}(?:\.\d{1,3}){3}\s+\S+/;
const UPDATE_PATTERN = /^#\s*Update time:\s*(.+)$/m;

export function hostsPath(): string {
	const override = process.env.HOSTS_PATH;
	if (override) return override;
	if (process.platform === "win32") {
		return path.join(
			process.env.SystemRoot ?? "C:\\Windows",
			"System32",
			"drivers",
			"etc",
			"hosts",
		);
	}
	return "/etc/hosts";
}

function detectEol(text: string): string {
	return text.includes("\r\n") ? "\r\n" : "\n";
}

function splitLinesKeepEnds(text: string): string[] {
	return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

function isEntryLine(line: string): boolean {
	return ENTRY_PATTERN.test(line);
}

function countBlockEntries(content: string): number {
	let inBlock = false;
	let count = 0;
	for (const line of splitLinesKeepEnds(content)) {
		const trimmed = line.trim();
		if (trimmed === START_MARK) {
			inBlock = true;
			continue;
		}
		if (trimmed === END_MARK) {
			inBlock = false;
			continue;
		}
		if (inBlock && isEntryLine(line)) count += 1;
	}
	return count;
}

export function extractUpdateTime(content: string): string | null {
	const match = UPDATE_PATTERN.exec(content);
	return match?.[1]?.trim() ?? null;
}

export function validateHostsContent(content: string): number {
	if (!content.includes(START_MARK) || !content.includes(END_MARK)) {
		throw new Error("内容缺少 GitHub520 起止标记");
	}
	if (/<!doctype|<html/i.test(content)) {
		throw new Error("返回的是 HTML 页面，不是 hosts 内容");
	}
	const entries = content
		.split(/\r?\n/)
		.filter((line) => isEntryLine(line)).length;
	if (entries < 5) {
		throw new Error(`有效 hosts 条目过少（${entries} 条）`);
	}
	return entries;
}

export function removeBlock(text: string): { text: string; removed: number } {
	const lines = splitLinesKeepEnds(text);
	const kept: string[] = [];
	let inBlock = false;
	let removed = 0;

	for (const line of lines) {
		const trimmed = line.trim();
		if (trimmed === START_MARK) {
			if (inBlock) {
				throw new Error("hosts 中存在嵌套的 GitHub520 Start 标记");
			}
			inBlock = true;
			continue;
		}
		if (trimmed === END_MARK) {
			if (!inBlock) {
				throw new Error("hosts 中存在 GitHub520 End 但没有对应的 Start");
			}
			inBlock = false;
			continue;
		}
		if (inBlock) {
			if (isEntryLine(line)) removed += 1;
			continue;
		}
		kept.push(line);
	}

	if (inBlock) {
		throw new Error("hosts 中的 GitHub520 块缺少 End 标记，已中止");
	}

	return { text: kept.join(""), removed };
}

export function appendBlock(text: string, block: string, eol: string): string {
	const normalized = block.replace(/\r?\n/g, eol).replace(/[\r\n]+$/, "") + eol;
	const base = text.replace(/[\r\n]+$/, "");
	return base.length > 0 ? `${base}${eol}${eol}${normalized}` : normalized;
}

function isAdmin(): boolean {
	if (process.platform === "win32") {
		return spawnSync("net", ["session"], { stdio: "ignore" }).status === 0;
	}
	const getuid = (process as { getuid?: () => number }).getuid;
	return typeof getuid === "function" && getuid() === 0;
}

function requireAdmin(): boolean {
	if (process.env.HOSTS_PATH || isAdmin()) return true;
	console.log("❌ 需要管理员权限才能修改 hosts。");
	console.log("请以管理员身份打开终端后重试，例如 PowerShell：");
	console.log(
		`  Start-Process -Verb RunAs bun -ArgumentList "${process.argv[1]} on"`,
	);
	return false;
}

function flushDns(): void {
	if (process.platform === "win32") {
		spawnSync("ipconfig", ["/flushdns"], { stdio: "inherit" });
		return;
	}
	if (process.platform === "darwin") {
		spawnSync("dscacheutil", ["-flushcache"], { stdio: "inherit" });
		spawnSync("killall", ["-HUP", "mDNSResponder"], { stdio: "ignore" });
		return;
	}
	spawnSync("resolvectl", ["flush-caches"], { stdio: "inherit" });
}

function backupHosts(filePath: string): string | null {
	if (!fs.existsSync(filePath)) return null;
	const stamp = new Date()
		.toISOString()
		.slice(0, 19)
		.replace(/[-:]/g, "")
		.replace("T", "-");
	const backupPath = `${filePath}.bak.${stamp}`;
	fs.copyFileSync(filePath, backupPath);
	pruneBackups(filePath);
	return backupPath;
}

function pruneBackups(filePath: string): void {
	const dir = path.dirname(filePath);
	const prefix = `${path.basename(filePath)}.bak.`;
	let names: string[];
	try {
		names = fs.readdirSync(dir);
	} catch {
		return;
	}
	const backups = names
		.filter((name) => name.startsWith(prefix))
		.sort()
		.reverse();
	for (const name of backups.slice(5)) {
		try {
			fs.rmSync(path.join(dir, name), { force: true });
		} catch {
			// ignore
		}
	}
}

function writeHostsAtomic(filePath: string, content: string): void {
	const dir = path.dirname(filePath);
	const tmp = path.join(dir, `.hosts.tmp-${process.pid}-${Date.now()}`);
	fs.writeFileSync(tmp, content, "utf8");
	try {
		fs.renameSync(tmp, filePath);
	} catch {
		try {
			fs.copyFileSync(tmp, filePath);
			fs.rmSync(tmp, { force: true });
		} catch (error) {
			try {
				fs.rmSync(tmp, { force: true });
			} catch {
				// ignore
			}
			throw error;
		}
	}
}

async function fetchText(url: string): Promise<string> {
	const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
	if (!res.ok) {
		throw new Error(`HTTP ${res.status}`);
	}
	return await res.text();
}

async function fetchHostsContent(): Promise<{
	content: string;
	source: string;
	entries: number;
	updateTime: string | null;
}> {
	const errors: string[] = [];
	for (const url of HOSTS_SOURCES) {
		try {
			const content = (await fetchText(url)).replace(/^\uFEFF/, "");
			const entries = validateHostsContent(content);
			return {
				content,
				source: url,
				entries,
				updateTime: extractUpdateTime(content),
			};
		} catch (error) {
			errors.push(`${url} -> ${(error as Error).message}`);
		}
	}
	throw new Error(`所有 hosts 源都获取失败：\n${errors.join("\n")}`);
}

async function enable(): Promise<number> {
	if (!requireAdmin()) return 1;

	const { content, source, entries, updateTime } = await fetchHostsContent();
	const filePath = hostsPath();
	const existing = fs.existsSync(filePath)
		? fs.readFileSync(filePath, "utf8")
		: "";
	const without = removeBlock(existing).text;
	const eol = existing
		? detectEol(existing)
		: process.platform === "win32"
			? "\r\n"
			: "\n";
	const next = appendBlock(without, content, eol);
	const backup = backupHosts(filePath);

	writeHostsAtomic(filePath, next);
	flushDns();

	console.log("✅ 已开启 GitHub520 hosts");
	console.log(`   来源: ${source}`);
	console.log(`   更新时间: ${updateTime ?? "未知"}`);
	console.log(`   条目: ${entries}`);
	console.log(`   路径: ${filePath}`);
	if (backup) console.log(`   备份: ${backup}`);
	return 0;
}

async function disable(): Promise<number> {
	const filePath = hostsPath();
	if (!fs.existsSync(filePath)) {
		console.log(`❌ 找不到 hosts 文件: ${filePath}`);
		return 1;
	}

	const existing = fs.readFileSync(filePath, "utf8");
	const { text, removed } = removeBlock(existing);
	if (removed === 0 && !existing.includes(START_MARK)) {
		console.log("GitHub520 未开启，无需关闭");
		return 0;
	}
	if (!requireAdmin()) return 1;

	const eol = detectEol(existing);
	const cleaned = text.replace(/[\r\n]+$/, "");
	const next = cleaned.length > 0 ? cleaned + eol : "";
	const backup = backupHosts(filePath);

	writeHostsAtomic(filePath, next);
	flushDns();

	console.log(`✅ 已关闭 GitHub520 hosts（移除 ${removed} 条）`);
	console.log(`   路径: ${filePath}`);
	if (backup) console.log(`   备份: ${backup}`);
	return 0;
}

function status(): number {
	const filePath = hostsPath();
	if (!fs.existsSync(filePath)) {
		console.log(`❌ 找不到 hosts 文件: ${filePath}`);
		return 1;
	}

	const content = fs.readFileSync(filePath, "utf8");
	const enabled = content.includes(START_MARK) && content.includes(END_MARK);
	const entries = enabled ? countBlockEntries(content) : 0;

	console.log(`GitHub520 hosts: ${enabled ? "已开启" : "未开启"}`);
	console.log(`   路径: ${filePath}`);
	if (enabled) {
		const updateTime = extractUpdateTime(content);
		console.log(`   更新时间: ${updateTime ?? "未知"}`);
		console.log(`   条目: ${entries}`);
	}
	return 0;
}

function printUsage(): void {
	console.log("用法：");
	console.log("  bun github-net.ts on       开启（拉取最新 hosts 并写入）");
	console.log("  bun github-net.ts off      关闭（移除 GitHub520 块）");
	console.log("  bun github-net.ts status   查看状态");
}

export async function main(argv: string[]): Promise<number> {
	const command = argv[0]?.trim().toLowerCase();
	if (command === "on") return enable();
	if (command === "off") return disable();
	if (command === "status") return status();
	printUsage();
	return command ? 1 : 0;
}

if (import.meta.main) {
	try {
		process.exitCode = await main(process.argv.slice(2));
	} catch (error) {
		console.error(`❌ ${(error as Error).message}`);
		process.exitCode = 1;
	}
}
