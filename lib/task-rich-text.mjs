/** @typedef {{type:string,text?:string,content?:RichNode[],marks?:{type:string}[],attrs?:{start?:number,type?:string|null}}} RichNode */
/** @typedef {RichNode & {type:'doc'}} RichDocument */

/** Normalize a small structured document; arbitrary HTML and attributes never render. */
/** @returns {RichDocument} */
export function validateRichDocument(value) {
  let nodes = 0, characters = 0;
  const allowed = new Set(['doc','paragraph','text','hardBreak','bulletList','orderedList','listItem']);
  function visit(node, depth = 0) {
    if (++nodes > 1000 || depth > 12 || !node || typeof node !== 'object' || Array.isArray(node) || !allowed.has(node.type)) throw new Error('Invalid rich text description.');
    if (Object.keys(node).some(key => !['type','text','content','marks','attrs'].includes(key))) throw new Error('Invalid rich text description.');
    /** @type {RichNode} */
    const result = {type:node.type};
    if (node.type === 'text') {
      if (typeof node.text !== 'string' || node.content || node.attrs) throw new Error('Invalid description text.');
      characters += node.text.length;
      if (characters > 20000) throw new Error('Description is too long.');
      result.text = node.text;
      if (node.marks) {
        if (!Array.isArray(node.marks) || node.marks.length > 4 || node.marks.some(mark => !mark || !['bold','italic','underline','strike'].includes(mark.type) || Object.keys(mark).some(key => key !== 'type'))) throw new Error('Invalid description formatting.');
        result.marks = node.marks.map(mark => ({type:mark.type}));
      }
    } else {
      if (node.text !== undefined || node.marks !== undefined || depth > 0 && node.type === 'doc') throw new Error('Invalid rich text description.');
      if (node.content !== undefined) {
        if (!Array.isArray(node.content) || node.type === 'hardBreak') throw new Error('Invalid rich text description.');
        const children = {doc:['paragraph','bulletList','orderedList'],paragraph:['text','hardBreak'],bulletList:['listItem'],orderedList:['listItem'],listItem:['paragraph','bulletList','orderedList']}[node.type] || [];
        if (node.content.some(child => !children.includes(child?.type)) || node.type === 'listItem' && node.content[0]?.type !== 'paragraph') throw new Error('Invalid description structure.');
        result.content = node.content.map(child => visit(child, depth + 1));
      }
      if (node.attrs) {
        if (node.type !== 'orderedList' || Object.keys(node.attrs).some(key => !['start','type'].includes(key)) || node.attrs.start !== undefined && (!Number.isInteger(node.attrs.start) || node.attrs.start < 1 || node.attrs.start > 10000) || node.attrs.type != null && !['1','A','a','I','i'].includes(node.attrs.type)) throw new Error('Invalid list formatting.');
        result.attrs = {start:node.attrs.start ?? 1};
      }
    }
    return result;
  }
  if (value?.type !== 'doc') throw new Error('Invalid rich text description.');
  return visit(value);
}

export function richTextPlainText(doc) {
  function visit(node) {
    if (node.type === 'text') return node.text || '';
    if (node.type === 'hardBreak') return '\n';
    const text = (node.content || []).map(visit).join('');
    return ['paragraph','listItem'].includes(node.type) ? text + '\n' : text;
  }
  return visit(doc).replace(/\n{3,}/g,'\n\n').trim();
}

/** @returns {RichDocument} */
export function plainTextDocument(text = '') {
  return {type:'doc',content:text.split('\n').map(line => ({type:'paragraph',...(line ? {content:[{type:'text',text:line}]} : {})}))};
}
