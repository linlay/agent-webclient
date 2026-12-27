import React, { useContext } from "react";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { SkinVisual, SkinVisualContext } from "@/shared/ui/SkinVisual";
import styles from "./ComposerSendIcon.module.css";

export function ComposerSendIcon() {
  const icon = useContext(SkinVisualContext)?.sendIcon;
  if (!icon) {
    return (
      <SkinVisual slot="chat.send" size={18}>
        <MaterialIcon name="arrow_upward" />
      </SkinVisual>
    );
  }
  return (
    <svg className={styles.art} width="22" height="22" viewBox="0 0 24 24"
      aria-hidden="true" focusable="false" strokeLinejoin="round" strokeLinecap="round">
      {icon === "kite" ? (
        <>
          <path className={styles.tail} d="M10 15C8 22 3 15 2 21M10 15C7 19 12 19 8 22"
            fill="none" stroke="currentColor" strokeWidth="1.55" />
          <path d="M3 8 17.8 2 22 13 10 17Z" fill="#ffb532" stroke="currentColor" strokeWidth="1.4" />
          <path d="M3 8 17.8 2 13 10ZM13 10 22 13 10 17Z" fill="#ff6251" />
          <path d="M3 8 17.8 2 22 13 10 17ZM3 8 22 13M17.8 2 10 17" stroke="currentColor" strokeWidth="1.25" fill="none" />
        </>
      ) : icon === "rocket" ? (
        <>
          <path className={styles.tail} d="M8 14Q3 14 2 22Q10 21 10 16Z" fill="#ffb13b" />
          <path d="M8 14 3 13Q5 8 11 9M10 16 11 21Q16 19 15 13" fill="#ff715f" stroke="currentColor" strokeWidth="1.3" />
          <path d="M7 13Q11 2 22 2Q22 13 11 17Z" fill="currentColor" />
          <circle cx="15.7" cy="8.3" r="2.8" fill="#36b9ef" />
          <circle cx="15" cy="7.6" r=".95" fill="white" />
        </>
      ) : (
        <>
          <path d="M2 10 22 2 15.5 22 10 15 6 18 6.7 13Z" fill="#55cfff" stroke="currentColor" strokeWidth="1.5" />
          <path d="M2 10 22 2 6.7 13Z" fill="currentColor" />
          <path d="M6.7 13 22 2 10 15 6 18Z" fill="#4777e7" />
          <path d="M10 15 22 2 15.5 22Z" fill="currentColor" />
          <path className={styles.tail} d="M2 16 3.5 14.5M3 21 5 19M9 21 10.5 19.5" stroke="#ffcd58" strokeWidth="1.5" />
        </>
      )}
    </svg>
  );
}
