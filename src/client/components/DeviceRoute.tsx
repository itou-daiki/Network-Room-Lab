import { useState } from "react";
import { CORE_ROLE_IDS, type CoreRoleId } from "../../shared/rolePractice";
import { roleDefinition } from "../../shared/scenario";
import type { RoomSnapshot } from "../../shared/types";

// All six devices use the same silhouettes in the introduction, role picker and observations.
export function DeviceIcon({ role }: { role: CoreRoleId }) {
  const light = "#e1efff", mid = "#87bdf5", ink = "#124b85", blue = "#1066bb";
  const server = role === "DNS_SERVER" ? "#007568" : "#b74a0a";
  return (
    <svg viewBox="0 0 72 60" aria-hidden="true" className="device-art"
      stroke={ink} strokeWidth="2" fill="white" strokeLinejoin="round" strokeLinecap="round">
      {role === "CLIENT_PC" ? <>
        <rect x="9" y="6" width="54" height="39" rx="4" fill={blue}/>
        <path d="M13 10H59V40H13Z" fill={light}/>
        <path d="M9 45H63L70 51V53Q70 55 66 55H6Q2 55 2 53V51Z" fill={mid}/>
        <path d="M2 51H70M29 47H43"/>
        <rect x="20" y="15" width="32" height="21" rx="2" />
        <path d="M20 21H52M25 18H26M30 18H31"/>
        <path d="m25 26 4 3-4 3m9 0h6" stroke={blue}/>
      </> : role === "ACCESS_POINT" ? <>
        <path d="M12 40V15M60 40V15" strokeWidth="4" stroke="var(--dit-blue)"/>
        <path d="M5 40 14 29H58L67 40V49L63 52H9L5 49Z" fill={light}/>
        <rect x="5" y="40" width="62" height="12" rx="3" fill={blue}/>
        <path d="M12 46h2m6 0h2m6 0h2" stroke="white" strokeWidth="3"/>
        <path d="M21 12Q36 -2 51 12M26 18Q36 9 46 18M31 24Q36 19 41 24" fill="none" strokeWidth="3" stroke="var(--dit-blue)"/>
        <circle cx="36" cy="29" r="2" fill={blue}/>
      </> : role === "L2_SWITCH" ? <>
        <path d="m3 29 9-16h48l9 16v18H3Z" fill={light}/>
        <path d="M18 24H34l-4-4M54 19H38l4 4" fill="none"/>
        <rect x="3" y="29" width="66" height="19" rx="2" fill={blue}/>
        {[9,21,33,45].map(x => <path key={x} d={`M${x} 35h9v8h-9z`} fill="white" strokeWidth="1.3"/>)}
        <path d="M60 36h2m-2 6h2" stroke="#74f5c0"/>
      </> : role === "ROUTER" ? <>
        <path d="M6 21v20a30 13 0 0 0 60 0V21Z" fill={blue}/>
        <ellipse cx="36" cy="21" rx="30" ry="14" fill={light}/>
        <path d="m19 16 11 4-8 1m31 5-11-4 8-1M24 26l-6 1 3-4m-3 4 12-5m18-6 6-1-3 4m3-4-12 5" fill="none"/>
        <path d="M18 40l3 1m5 1 3 1m6 0h3" stroke="white" strokeWidth="3"/>
      </> : <>
        <g stroke={server}>
          <rect x="12" y="5" width="39" height="49" rx="4" fill={server}/>
          {[9,23,37].map(y => <g key={y}>
            <rect x="16" y={y} width="31" height="11" rx="2" />
            <path d={`M21 ${y+5.5}h2m5 0h9`}/>
          </g>)}
          {role === "DNS_SERVER" ? <>
            <circle cx="50" cy="39" r="15" fill="#dcf7ef"/>
            <ellipse cx="50" cy="39" rx="6" ry="15" fill="none"/>
            <path d="M36 34H64M36 44H64"/>
          </> : <>
            <rect x="31" y="23" width="36" height="31" rx="3" fill="#fff4e5"/>
            <path d="M31 31H67M36 27h1m4 0h1M43 38l-5 5 5 5m12-10 5 5-5 5m-4-11-4 12" fill="none"/>
          </>}
        </g>
      </>}
    </svg>
  );
}

const purpose: Record<CoreRoleId, string> = {
  CLIENT_PC: "名前からIPアドレスを調べ、その宛先へページを要求します。",
  ACCESS_POINT: "PCの無線と、スイッチにつながる有線の間を中継します。",
  L2_SWITCH: "同じネットワーク内で、宛先のMACアドレスに対応するポートへ転送します。",
  ROUTER: "宛先IPアドレスを調べて、別のネットワークへの送り先を決めます。",
  DNS_SERVER: "PCが尋ねたサイト名に対応するIPアドレスを返します。",
  WEB_SERVER: "PCからの要求に応じて、ページのデータを返します。",
};

export function assignedTo(snapshot: RoomSnapshot, role: CoreRoleId) {
  if (snapshot.room.learningMode === "SOLO") return "";
  if (snapshot.viewer.role === role) return "自分";
  const owner = snapshot.room.participants.find(p => p.role === role);
  return owner?.connectionState === "online" ? owner.displayName : "班で担当";
}

interface RouteProps {
  snapshot?: RoomSnapshot;
  active?: CoreRoleId;
  onSelect?: (role: CoreRoleId) => void;
}

export function DeviceRoute({ snapshot, active, onSelect }: RouteProps) {
  // The lines show possible connections, never the result of a hidden probe.
  return <div className="wiring" role="group" aria-label="PCから無線AP、L2スイッチ、ルータを経てDNSとWebに分かれる経路">
    <div className="wiring-plan">
      <div aria-hidden="true" className="wire-branch" />
      {CORE_ROLE_IDS.map(role => {
        const name = snapshot ? assignedTo(snapshot, role) : "";
        const props = { className: "wire-device", "data-device": role, "data-active": active === role };
        const content = <>
          <DeviceIcon role={role}/>
          <span><b>{roleDefinition(role).shortLabel}{role === "L2_SWITCH" && <span>スイッチ</span>}</b>
            {name && <small title={name}>{name}</small>}
          </span>
        </>;
        return onSelect
          ? <button key={role} {...props} type="button" aria-pressed={active === role} onClick={() => onSelect(role)}>{content}</button>
          : <div key={role} {...props}>{content}</div>;
      })}
    </div>
  </div>;
}

export function DeviceGuide() {
  const [role, setRole] = useState<CoreRoleId>("CLIENT_PC");
  return <aside className="device-guide">
    <h2>Webページが開くまで</h2>
    <p>機器を選ぶと、その仕事が分かります。</p>
    <DeviceRoute active={role} onSelect={setRole} />
    <div className="device-reading" aria-live="polite">
      <b>{roleDefinition(role).label}</b>
      <p>{purpose[role]}</p>
    </div>
    <ol>
      <li><b>1</b><span><strong>名前を調べる</strong>DNSにサイト名を伝え、IPアドレスを受け取る。</span></li>
      <li><b>2</b><span><strong>ページを受け取る</strong>そのIPアドレスを使ってWebサーバに要求を送る。</span></li>
    </ol>
  </aside>;
}
