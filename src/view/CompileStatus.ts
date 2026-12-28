/*				COMPILESTATUS.TS
    What is being compiled, and for how long: "Compiling spectralFreeze… 4 s", in a pill. In the middle of the waiting
    page when it is shown (a module is added, a scene is opened), else at the bottom of the stage (the code or the
    modulations of a module changed: the scene can still be used). Shown after 300 ms (css/Theme.css): a short
    compilation does not flash.
*/

import { Utilitary } from "../Utilitary";

export class CompileStatus {
    private static fTimer = 0;

    // Returns what ends it: without effect once another program is compiled.
    static start(name: string): () => void {
        window.clearInterval(this.fTimer);
        const begin = performance.now();
        const show = () => {
            const seconds = Math.floor((performance.now() - begin) / 1000);
            const text = Utilitary.messageResource.compiling.replace("{name}", name) + (seconds > 0 ? ` ${seconds} s` : "");
            const pill = this.pill();
            pill.lastElementChild!.textContent = text;
            pill.classList.add("shown");
        };
        show();
        const timer = this.fTimer = window.setInterval(show, 250);
        return () => { if (this.fTimer == timer) this.stop(); };
    }

    private static stop(): void {
        window.clearInterval(this.fTimer);
        this.fTimer = 0;
        document.getElementById("compileStatus")?.classList.remove("shown");
    }

    private static pill(): HTMLElement {
        let pill = document.getElementById("compileStatus");
        if (!pill) {
            pill = document.createElement("div");
            pill.id = "compileStatus";
            pill.setAttribute("role", "status");
            pill.append(document.createElement("span"), document.createElement("span"));
            pill.firstElementChild!.className = "loading-spinner";
            document.body.appendChild(pill);
        }
        return pill;
    }
}
