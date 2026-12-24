import { spawnSync } from "node:child_process";
import open from "open";

const SAVE_DIR = "C:\\downloads";

const GITHUB_PATTERN = /^https:\/\/github\.com\/(.+)/;

const ARIA2_ARGS = [
	"-x",
	"16",
	"-s",
	"16",
	"--file-allocation=none",
	"--connect-timeout=15",
	"--max-tries=2",
] as const;


// 构建下载镜像列表
function buildMirrorUrls(originalUrl: string): string[] {
	const match = GITHUB_PATTERN.exec(originalUrl);
	if (!match) return [originalUrl];
	const repoPath = match[1] ?? "";
	return [
		`https://gh-proxy.org/https://github.com/${repoPath}`,
		`https://v4.gh-proxy.org/https://github.com/${repoPath}`,
		`https://v6.gh-proxy.org/https://github.com/${repoPath}`,
		`https://cdn.gh-proxy.org/https://github.com/${repoPath}`,
		`https://xget.xi-xu.me/gh/${repoPath}`,
		originalUrl,
	];
}

function download(url: string): T.DownloadResult {
	const result = spawnSync("aria2c", [...ARIA2_ARGS, "-d", SAVE_DIR, url], {
		stdio: "inherit", // 子进程将使用父进程的标准输入输出。(将实时日志打印到终端)
	});

	if (result.error) {
		const code = (result.error as { code?: string }).code;
		if (code === "ENOENT") {
			return "not-installed";
		}
		console.log(
			`⚠️ 发生未知错误：${result.error.message}，准备尝试下一个镜像...`,
		);
		return "failed";
	}

	if (result.status === 0) {
		return "ok";
	}

	console.log("❌ 当前镜像下载失败，准备尝试下一个镜像...");
	return "failed";
}

async function browser(url: string) {
	await open("https://example.com");
}



async function main() {
	const args = process.argv.slice(2);
	const value = args[0];
	// 链接下载
	let res = api.buildMirrorUrls(value)
	for (const url of res) {
		console.log(`🔗 Start downloading ${url}`);
		const result = api.download(res[0])
		if (result === "ok") {
			console.log(`\n✅ Download completed! The file is saved in: ${SAVE_DIR}`);
			return 0;
		}
		if (result === "not-installed") {
			console.log("\n❌ 错误：请先安装 aria2 并加入系统 PATH");
			return 1;
		}
	}
	console.log("\n❌ All attempts to mirror have failed. Please check your network connection or try again later.");
	return 1;
}



namespace T {
	export type DownloadResult = "ok" | "not-installed" | "failed";
	export interface API {
		buildMirrorUrls(originalUrl: string): string[],
		download(url: string): DownloadResult,
		browser(url: string): void,
	}
}


const api: T.API = {
	buildMirrorUrls,
	download,
	browser,
}



if (import.meta.main) {
	main()
}
