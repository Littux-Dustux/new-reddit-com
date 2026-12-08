import type { Extension as FromMarkdownExtension } from "mdast-util-from-markdown";
import type {
	Construct,
	Effects,
	Extension as MicromarkExtension,
	State,
	TokenizeContext,
} from "micromark-util-types";

declare module "micromark-util-types" {
	interface TokenTypeMap {
		spoiler: "spoiler";
		spoilerMarker: "spoilerMarker";
		spoilerText: "spoilerText";
	}
}

const spoiler: Construct = {
	tokenize: tokenizeSpoiler,
};

const completeSpoiler: Construct = {
	partial: true,
	tokenize(effects, ok, nok) {
		return start;

		function start(code: number | null): State | undefined {
			if (code !== 33) return nok(code);
			effects.consume(code);
			return content;
		}

		function content(code: number | null): State | undefined {
			if (code === null) return nok(code);
			if (code === 33) {
				effects.consume(code);
				return closingMarker;
			}

			effects.consume(code);
			return content;
		}

		function closingMarker(code: number | null): State | undefined {
			if (code === 60) {
				effects.consume(code);
				return ok;
			}

			if (code === null) return nok(code);
			return content(code);
		}
	},
};

const spoilerClosingMarker: Construct = {
	partial: true,
	tokenize(effects, ok, nok) {
		return start;

		function start(code: number | null): State | undefined {
			if (code !== 33) return nok(code);
			effects.consume(code);
			return lessThan;
		}

		function lessThan(code: number | null): State | undefined {
			if (code !== 60) return nok(code);
			effects.consume(code);
			return ok;
		}
	},
};

function tokenizeSpoiler(
	this: TokenizeContext,
	effects: Effects,
	ok: State,
	nok: State,
): State {
	return start;

	function start(code: number | null): State | undefined {
		return effects.check(completeSpoiler, open, nok)(code);
	}

	function open(code: number | null): State | undefined {
		effects.enter("spoiler");
		effects.enter("spoilerMarker");
		effects.consume(code);
		effects.exit("spoilerMarker");
		effects.enter("spoilerText", { contentType: "text" });
		return content;
	}

	function content(code: number | null): State | undefined {
		if (code === null) return nok(code);
		if (code === 33) {
			return effects.check(spoilerClosingMarker, close, content)(code);
		}

		effects.consume(code);
		return content;
	}

	function close(code: number | null): State | undefined {
		effects.exit("spoilerText");
		effects.enter("spoilerMarker");
		effects.consume(code);
		return closingLessThan;
	}

	function closingLessThan(code: number | null): State | undefined {
		effects.consume(code);
		effects.exit("spoilerMarker");
		effects.exit("spoiler");
		return ok;
	}
}

export function spoilerSyntax(): MicromarkExtension {
	return { text: { 33: spoiler } };
}

export function spoilerFromMarkdown(): FromMarkdownExtension {
	return {
		enter: {
			spoiler(token) {
				this.enter(
					{ type: "spoiler", children: [] } as unknown as Parameters<typeof this.enter>[0],
					token,
				);
			},
		},
		exit: {
			spoiler(token) {
				this.exit(token);
			},
		},
	};
}
