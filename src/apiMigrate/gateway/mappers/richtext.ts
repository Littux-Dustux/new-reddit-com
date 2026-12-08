import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmAutolinkLiteral } from "micromark-extension-gfm-autolink-literal";
import { gfmAutolinkLiteralFromMarkdown } from "mdast-util-gfm-autolink-literal";
import { spoilerFromMarkdown, spoilerSyntax } from "./spoilerMarkdown";
import {
	FormattingFlag,
	type AnimatedImage,
	type BlockQuote,
	type CodeBlock,
	type DocumentNode,
	type FormatRange,
	type Heading,
	type HeadingText,
	type HorizontalRule,
	type Image,
	type Link,
	type List,
	type ListChild,
	type ListItem,
	type Media,
	type ParagraphContentNode,
	type PlainText,
	type RichTextContent,
	type Table,
	type TableCell,
	type TableCellText,
	type Video,
	type BlockQuoteNode,
} from "../types/richtext";



type MarkdownNode = {
	type: string;
	value?: string;
	children?: MarkdownNode[];
	url?: string;
	title?: string | null;
	alt?: string | null;
	ordered?: boolean;
	lang?: string | null;
	depth?: number;
	align?: (string | null)[];
};

type MediaMetadata = {
	e?: string;
	m?: string;
};

function getChildren(node: MarkdownNode): MarkdownNode[] {
	return node.children ?? [];
}

function mediaFromPreviewLink(
	node: MarkdownNode,
	mediaMetadata: Record<string, unknown>,
): Image | AnimatedImage | undefined {
	const previewUrl = node.type === "text"
		? node.value?.trim()
		: node.type === "link" && node.children?.length === 1 && node.children[0]?.type === "text"
			? node.url
			: undefined;
	if (!previewUrl) return undefined;

	const match = /^https:\/\/preview\.redd\.it\/([A-Za-z0-9_-]+)\.(png|gif|jpe?g)(?:\?[^\s#]*)?(?:#\S*)?$/i.exec(previewUrl);
	const assetId = match?.[1];
	const extension = match?.[2]?.toLowerCase();
	if (!assetId || !extension) return undefined;

	const metadata = mediaMetadata[assetId];
	if (!metadata || typeof metadata !== "object") return undefined;

	const media = metadata as MediaMetadata;
	const isGif = extension === "gif" || media.e === "AnimatedImage" || media.m?.toLowerCase() === "image/gif";
	return isGif ? { e: "gif", id: assetId } : { e: "img", id: assetId };
}

function textNodes(text: string, flags: FormattingFlag[] = []): PlainText[] {
	if (!text) return [];

	const nodes: PlainText[] = [];
	const mentions = /(^|[^A-Za-z0-9_./])([ru])\/([A-Za-z0-9_-]+)/g;
	let lastIndex = 0;
	for (const match of text.matchAll(mentions)) {
		const index = match.index;
		const prefix = match[1] ?? "";
		const kind = match[2];
		const name = match[3];
		if (!kind || !name) continue;
		const mentionStart = index + prefix.length;

		if (mentionStart > lastIndex) {
			appendFormattedText(nodes, text.slice(lastIndex, mentionStart), flags);
		}
		if (kind === "r") {
			nodes.push({ e: "r/", t: name, l: true });
		} else {
			nodes.push({ e: "u/", t: name, l: true });
		}
		lastIndex = mentionStart + 2 + name.length;
	}

	appendFormattedText(nodes, text.slice(lastIndex), flags);
	return nodes;
}

function appendFormattedText(nodes: PlainText[], text: string, flags: FormattingFlag[]): void {
	if (!text) return;
	nodes.push({
		e: "text",
		t: text,
		...(flags.length
			? { f: flags.map(flag => [flag, 0, text.length] as FormatRange) }
			: {}),
	});
}

function inlineText(nodes: PlainText[]): string {
	return nodes.map(node => {
		switch (node.e) {
			case "r/":
			case "u/":
				return `${node.e}${node.t}`;
			case "@":
				return `@${node.t}`;
			case "br":
				return "\n";
			default:
				return node.t;
		}
	}).join("");
}

function inlineFormatting(nodes: PlainText[]): FormatRange[] {
	let offset = 0;
	const ranges: FormatRange[] = [];
	for (const node of nodes) {
		if (node.e === "text" || node.e === "link") {
			for (const [flag, start, length] of node.f ?? []) {
				ranges.push([flag, offset + start, length]);
			}
		}
		offset += node.e === "br" ? 1 : node.e === "r/" || node.e === "u/"
			? node.t.length + 2
			: node.e === "p/" || node.e === "c/" ? node.t.length + 2
			: node.e === "@" ? node.t.length + 1 : node.t.length;
	}
	return ranges;
}

function inlineNodes(children: MarkdownNode[], flags: FormattingFlag[] = []): ParagraphContentNode[] {
	const result: ParagraphContentNode[] = [];

	for (const node of children) {
		switch (node.type) {
			case "text":
			case "html":
				result.push(...textNodes(node.value ?? "", flags));
				break;
			case "break":
				result.push({ e: "br" });
				break;
			case "inlineCode":
				{
					const code = node.value ?? "";
					if (code) {
						result.push({
							e: "text",
							t: code,
							f: [...flags, FormattingFlag.monospace].map(flag => [flag, 0, code.length]),
						});
					}
				}
				break;
			case "strong":
			case "emphasis":
			case "delete": {
				const flag = node.type === "strong"
					? FormattingFlag.bold
					: node.type === "emphasis" ? FormattingFlag.italic : FormattingFlag.strikethrough;
				const nested = inlineNodes(getChildren(node), [...flags, flag]);
				result.push(...nested);
				break;
			}
			case "link": {
				const label = inlineNodes(getChildren(node), flags).filter(
					(child): child is PlainText => child.e !== "img" && child.e !== "gif" && child.e !== "video",
				);
				result.push({
					e: "link",
					t: inlineText(label),
					u: (node.url?.startsWith('javascript:') ? undefined : node.url) ?? '',
					...(node.title ? { a: node.title } : {}),
					...(inlineFormatting(label).length ? { f: inlineFormatting(label) } : {}),
				});
				break;
			}
			case "image": {
				const alt = node.alt ?? "";
				const caption = node.title ?? undefined;
				let image: Image | AnimatedImage | Video;
				if (alt === "video") {
					image = { e: "video", id: node.url ?? "", ...(caption ? { c: caption } : {}) };
				} else if (alt === "gif") {
					image = { e: "gif", id: node.url ?? "", ...(caption ? { c: caption } : {}) };
				} else {
					image = {
						e: "img",
						...(alt === "img" ? { id: node.url ?? "" } : { mediaUrl: node.url ?? "" }),
						...(caption ? { c: caption } : {}),
					};
				}
				result.push(image);
				break;
			}
			case "spoiler":
				result.push({
					e: "spoilertext",
					c: inlineNodes(getChildren(node), flags).filter(
						(child): child is PlainText =>
							child.e !== "img" && child.e !== "gif" && child.e !== "video",
					),
				});
				break;
			default:
				if (node.children) result.push(...inlineNodes(node.children, flags));
				else if (node.value) result.push(...textNodes(node.value, flags));
		}
	}

	return result;
}

function toHeading(node: MarkdownNode): Heading {
	const children: HeadingText[] = inlineNodes(getChildren(node))
		.filter((child): child is PlainText => child.e !== "img" && child.e !== "gif" && child.e !== "video")
		.map(child => child.e === "text" ? { e: "raw", t: child.t }
			: child.e === "br" ? { e: "raw", t: "\n" } : child);
	return {
		e: "h",
		l: Math.min(6, Math.max(1, node.depth ?? 1)) as Heading["l"],
		...(children.length ? { c: children } : {}),
	};
}

function toListItem(node: MarkdownNode, mediaMetadata: Record<string, unknown>): ListItem {
	return {
		e: "li",
		c: getChildren(node).flatMap(child => toBlock(child, mediaMetadata)).filter(
			(child): child is ListChild => ["blockquote", "code", "h", "hr", "img", "gif", "video", "list", "par", "table"].includes(child.e),
		),
	};
}

function isBlockQuoteNode(node: DocumentNode): node is BlockQuoteNode {
	return ["blockquote", "code", "h", "hr", "img", "gif", "video", "list", "par", "table"].includes(node.e);
}

function tableCellContent(node: MarkdownNode): TableCellText[] {
	return inlineNodes(getChildren(node)).flatMap(child =>
		child.e === "br" ? [{ e: "text" as const, t: "\n" }] : [child],
	).filter(
		(child): child is TableCellText => ["text", "link", "r/", "p/", "c/", "u/", "@", "spoilertext", "img", "gif", "video"].includes(child.e),
	);
}

function toTable(node: MarkdownNode): Table {
	const rows = getChildren(node);
	const header = getChildren(rows[0] ?? { type: "" }).map((cell, index) => ({
		...(node.align?.[index] === "left" ? { a: "L" as const }
			: node.align?.[index] === "right" ? { a: "R" as const }
				: node.align?.[index] === "center" ? { a: "C" as const } : {}),
		c: tableCellContent(cell),
	}));
	const body = rows.slice(1).map(row =>
		getChildren(row).map(cell => ({ c: tableCellContent(cell) } satisfies TableCell)),
	);
	return { e: "table", h: header, c: body };
}

function isMediaNode(node: ParagraphContentNode): node is Media {
	return node.e === "img" || node.e === "gif" || node.e === "video";
}

function toBlock(node: MarkdownNode, mediaMetadata: Record<string, unknown>): DocumentNode[] {
	switch (node.type) {
		case "paragraph": {
			const children = getChildren(node);
			if (children.length === 1) {
				const previewMedia = mediaFromPreviewLink(children[0]!, mediaMetadata);
				if (previewMedia) return [previewMedia];
			}
			const content = inlineNodes(children);
			const onlyChild = content[0];
			if (content.length === 1 && onlyChild && isMediaNode(onlyChild)) {
				return [onlyChild];
			}
			return [{ e: "par", c: content }];
		}
		case "heading":
			return [toHeading(node)];
		case "thematicBreak":
			return [{ e: "hr" } satisfies HorizontalRule];
		case "blockquote": {
			const children = getChildren(node);
			const [paragraph] = children;
			const paragraphChildren = paragraph?.type === "paragraph" ? getChildren(paragraph) : [];
			if (
				paragraph &&
				children.length === 1 &&
				paragraphChildren.length === 1 &&
				paragraphChildren[0]?.type === "spoiler"
			) {
				return toBlock(paragraph, mediaMetadata);
			}
			return [{
				e: "blockquote",
				c: children.flatMap(child => toBlock(child, mediaMetadata)).filter(isBlockQuoteNode),
			} satisfies BlockQuote];
		}
		case "code":
			return [{
				e: "code",
				c: [{ e: "raw", t: node.value ?? "" }],
				...(node.lang ? { l: node.lang } : {}),
			} satisfies CodeBlock];
		case "list":
			return [{
				e: "list",
				o: node.ordered ?? false,
				c: getChildren(node).map(child => toListItem(child, mediaMetadata)),
			} satisfies List];
		case "html":
			return [{ e: "par", c: [{ e: "text", t: node.value ?? "" }] }];
		case "table":
			return [toTable(node)];
		default:
			return node.children ? node.children.flatMap(child => toBlock(child, mediaMetadata)) : [];
	}
}

export function markdownToRichText(
	markdown: string,
	mediaMetadata: Record<string, unknown> = {},
): RichTextContent {

	const tree = fromMarkdown(markdown, {
		extensions: [
			gfmAutolinkLiteral(),
			spoilerSyntax(),
			{ disable: { null: ["htmlFlow", "htmlText"] } },
		],
		mdastExtensions: [
			gfmAutolinkLiteralFromMarkdown(),
			spoilerFromMarkdown(),
		],
	}) as unknown as MarkdownNode;

	return { document: getChildren(tree).flatMap(node => toBlock(node, mediaMetadata)) };
}

export default markdownToRichText;
