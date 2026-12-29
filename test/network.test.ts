import { describe, expect, it } from "vitest";

import { isSameSubnet, simulateDiagnostic, validateInterfaceConfig, ipv4Network } from "../src/shared/network";
import { DEFAULT_LINKS, protocolStepsForTarget, devicesForTarget } from "../src/shared/scenario";
import { localPracticeOutput } from "../src/shared/practice";
import type { ActiveFault, LearningTarget } from "../src/shared/types";

const learningTarget: LearningTarget = {
  url: "https://example.com/lesson",
  hostname: "example.com",
  requestTarget: "/lesson",
  ipv4Addresses: ["93.184.216.34"],
  primaryIpv4: "93.184.216.34",
  dnsTtl: 240,
  resolvedAt: "2026-07-23T00:00:00.000Z",
  resolver: "Cloudflare 1.1.1.1（DNS over HTTPS）",
};

describe("network learning model", () => {
  it("uses the configured PC for ARP, the diagram and both directions of DNS", () => {
    const config = {address:"192.168.10.67", prefix:25, gateway:"192.168.10.1", dns:"1.1.1.1"};
    expect(localPracticeOutput("ARP", config).lines[0]).toContain(config.address);
    expect(devicesForTarget(learningTarget, config.address).find(d => d.id === "pc")?.address).toBe(config.address);
    const packets = protocolStepsForTarget(learningTarget, config.address).filter(s => s.protocol === "DNS");
    const data = JSON.stringify(packets);
    expect(data).toContain("192.168.10.67 → 1.1.1.1");
    expect(data).toContain("1.1.1.1 → 192.168.10.67");
    expect(data).not.toContain("192.168.10.23");
  });

  it("calculates the entered network and rejects empty address parts", () => {
    expect(ipv4Network("192.168.10.67", 25)).toBe("192.168.10.0/25");
    expect(ipv4Network("192.168.10.211", 26)).toBe("192.168.10.192/26");
    expect(ipv4Network("192.168..23", 24)).toBeUndefined();
    expect(ipv4Network("192.168.10.23", 33)).toBeUndefined();
  });

  it.each([
    ["AP_DOWN", false, false, false, false],
    ["CABLE_CUT", false, false, false, false],
    ["BAD_GATEWAY", true, false, false, false],
    ["DNS_DOWN", true, false, true, false],
    ["ROUTE_MISSING", true, false, false, false],
    ["CERT_ERROR", true, true, true, false],
    ["WEB_DOWN", true, true, true, false],
  ] as const)("keeps the 4 probes consistent for %s", (type, lan, dns, direct, web) => {
    const faults = [{ type, target: "", symptom: "", injectedAt: "" }];
    const run = (tool: "PING" | "NSLOOKUP" | "HTTPS", target: string) =>
      simulateDiagnostic(tool, target, faults, "p", "", "id", { learningTarget });
    const lookup = run("NSLOOKUP", "example.com");
    const ping = run("PING", learningTarget.primaryIpv4);
    const page = run("HTTPS", "example.com");
    expect([run("PING", "192.168.10.1").success, lookup.success, ping.success, page.success]).toEqual([lan, dns, direct, web]);
    expect(ping.observations?.DNS_SERVER).toBe("問い合わせなし");
    if (type === "CABLE_CUT") expect(page.observations?.ROUTER).toBe("受信記録なし");
    if (type === "DNS_DOWN") {
      expect(page.observations?.ROUTER).toContain("DNS宛てのみ");
      expect(page.observations?.DNS_SERVER).toContain("応答なし");
      expect(page.observations?.CLIENT_PC).toContain("接続要求は未送信");
      expect(page.observations?.WEB_SERVER).toBe("受信記録なし");
      expect(ping.observations?.WEB_SERVER).toContain("返信");
    }
    if (type === "WEB_DOWN") expect(page.observations?.ROUTER).toContain("DNS宛てとWeb宛て");
  });

  it("distinguishes a missing record from a device outside the probe path", () => {
    const run = (tool: "PING" | "NSLOOKUP", target: string) =>
      simulateDiagnostic(tool, target, [], "p", "", "id", { learningTarget }).observations;
    expect(run("PING", "192.168.10.1")?.WEB_SERVER).toBe("この通信の宛先外");
    expect(run("NSLOOKUP", learningTarget.hostname)?.WEB_SERVER).toBe("この通信の宛先外");
    expect(run("PING", learningTarget.primaryIpv4)?.WEB_SERVER).toContain("返信");
  });

  it("never invents replies for an unknown IP, and uses all addresses from this room", () => {
    const run = (tool: "TRACEROUTE" | "PING" | "HTTPS", target: string) => simulateDiagnostic(
      tool, target, [], "p", "", "id", {learningTarget: {...learningTarget, ipv4Addresses: [learningTarget.primaryIpv4, "192.0.2.22"]}},
    );
    for (const tool of ["PING", "TRACEROUTE", "HTTPS"] as const) {
      const miss = run(tool, "203.0.113.42");
      expect(miss.success).toBe(false);
      expect(miss.output.join(" ")).not.toMatch(/reply from|200 OK/);
      expect(miss.observations?.WEB_SERVER).toBe("この通信の宛先外");
    }
    expect(run("PING", "192.0.2.22").observations?.WEB_SERVER).toContain("返信");
    expect(run("HTTPS", "EXAMPLE.COM").success).toBe(true);
  });

  it("separates name lookup from sending an HTTPS request over a broken server link", () => {
    const run = (link: string) => simulateDiagnostic("HTTPS", "example.com", [], "p", "", "id", {
      learningTarget, links: DEFAULT_LINKS.map(item => ({ ...item, up: item.id !== link })),
    });
    expect(run("internet-dns").observations?.CLIENT_PC).toContain("接続要求は未送信");
    expect(run("internet-web").observations?.CLIENT_PC).not.toContain("未送信");
    expect(run("internet-web").observations?.DNS_SERVER).toContain("返信");
    expect(run("internet-web").observations?.WEB_SERVER).toBe("受信記録なし");
  });

  it("distinguishes local and remote IPv4 networks", () => {
    expect(isSameSubnet("192.168.10.23", "192.168.10.1", 24)).toBe(true);
    expect(isSameSubnet("192.168.10.23", "203.0.113.80", 24)).toBe(false);
    expect(isSameSubnet("10.1.15.8", "10.1.31.9", 19)).toBe(true);
  });

  it("rejects an off-subnet default gateway", () => {
    const errors = validateInterfaceConfig({
      address: "192.168.10.23",
      prefix: 24,
      gateway: "192.168.20.1",
      dns: "1.1.1.1",
    });
    expect(errors.some((error) => error.includes("PC（192.168.10.23/24）と出口（192.168.20.1）が同じネットワークにありません"))).toBe(true);
  });

  it("separates DNS failure from IP reachability", () => {
    const faults: ActiveFault[] = [
      {
        type: "DNS_DOWN",
        target: "dns",
        symptom: "WebサーバのIPアドレスを指定すると届きますが、Webサイト名では届きません。",
        injectedAt: "2026-07-22T00:00:00.000Z",
      },
    ];
    const lookup = simulateDiagnostic(
      "NSLOOKUP",
      "www.mext.go.jp",
      faults,
      "p_1",
      "2026-07-22T00:00:00.000Z",
      "diag_1",
    );
    const ping = simulateDiagnostic(
      "PING",
      "203.0.113.80",
      faults,
      "p_1",
      "2026-07-22T00:00:00.000Z",
      "diag_2",
    );
    expect(lookup.success).toBe(false);
    expect(ping.success).toBe(true);
  });

  it("reflects a learner-disconnected link in command output", () => {
    const links = DEFAULT_LINKS.map((link) => ({ ...link, up: link.id !== "ap-switch" }));
    const result = simulateDiagnostic(
      "PING",
      "192.168.10.1",
      [],
      "p_1",
      "2026-07-22T00:00:00.000Z",
      "diag_link",
      {
        links,
        interfaceConfig: { address: "192.168.10.23", prefix: 24, gateway: "192.168.10.1", dns: "1.1.1.1" },
      },
    );
    expect(result.success).toBe(false);
    expect(result.output.join(" ")).toContain("ap-switch");
  });

  it("shows the room creation DNS result only for the selected hostname", () => {
    const saved = simulateDiagnostic("NSLOOKUP", "example.com", [], "p_1", "2026-07-23T00:00:00.000Z", "diag_dns", { learningTarget });
    expect(saved.success).toBe(true);
    expect(saved.output.join(" ")).toContain("93.184.216.34");
    expect(saved.output.join(" ")).toContain("Cloudflare 1.1.1.1");
    expect(saved.inference).toContain("実際に問い合わせ");

    const other = simulateDiagnostic("NSLOOKUP", "www.mext.go.jp", [], "p_1", "2026-07-23T00:00:00.000Z", "diag_other", { learningTarget });
    expect(other.success).toBe(false);
    expect(other.output.join(" ")).not.toContain("93.184.216.34");
  });

  it("lets ping reach a stopped web server while HTTPS still fails", () => {
    const faults: ActiveFault[] = [{ type: "WEB_DOWN", target: "web", symptom: "Web停止", injectedAt: "2026-07-22T00:00:00.000Z" }];
    const ping = simulateDiagnostic("PING", "203.0.113.80", faults, "p_1", "2026-07-22T00:00:00.000Z", "diag_ping");
    const https = simulateDiagnostic("HTTPS", "www.mext.go.jp", faults, "p_1", "2026-07-22T00:00:00.000Z", "diag_https");
    expect(ping.success).toBe(true);
    expect(https.success).toBe(false);
    expect(https.output.join(" ")).toContain("connection refused");
  });
});
