import type { ReactNode } from "react";

import { localRooms, tabRooms } from "../roomStorage";

function Credit({ position }: { position: "header" | "footer" }) {
  return (
    <a data-dit-credit={position} href="https://dit-lab.jp/profile/" target="_blank" rel="noopener noreferrer">
      Created by Dit-Lab,(Daiki ITO)
    </a>
  );
}

export function LabHeader({ title, children }: { title?: string; children?: ReactNode }) {
  return (
    <>
      <header className={children ? "lab-header room-header" : "lab-header"}>
        <a data-dit-logo="" href="https://dit-lab.jp/" target="_blank" rel="noopener noreferrer">
          <img src="/dit-lab.svg" alt="Dit-Lab." />
        </a>
        <div className="lab-brand">
          <h1>Network Room Lab</h1>
          <Credit position="header" />
        </div>
        {children && (
          <div className="lab-tools">
            <strong className="lab-title" title={title}>{title}</strong>
            {children}
          </div>
        )}
        <button type="button" data-dit-theme-toggle="" aria-label="ダークモード" aria-pressed="false" />
      </header>
      {(localRooms.temporary || tabRooms.temporary) && (
        <p className="storage-notice" role="status">この端末では再読み込み後に部屋へ戻れないことがあります。授業中はこのタブを開いたままにしてください。</p>
      )}
    </>
  );
}

export function LabFooter({ children }: { children?: ReactNode }) {
  return (
    <footer className="lab-footer">
      <Credit position="footer" />
      {children && <div>{children}</div>}
    </footer>
  );
}
