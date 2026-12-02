import { supportsPrimaryChat } from "./primaryChatIntent";
it("uses only BOT for dispatch navigation",()=>{expect(supportsPrimaryChat("bot")).toBe(true);for(const mode of ["GENERAL","CODER","KBASE","TEAM",undefined])expect(supportsPrimaryChat(mode)).toBe(false);});
