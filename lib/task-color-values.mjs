export const TASK_COLOR_HEX = {blue:"#287acc",green:"#2d8650",orange:"#bd701c",red:"#bd3e50",purple:"#8053b7",teal:"#22818a",gray:"#667c94"};
export const isTaskColor = value => typeof value === "string" && (Object.hasOwn(TASK_COLOR_HEX,value) || /^#[0-9a-fA-F]{6}$/.test(value));
export const taskColorHex = value => typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : Object.hasOwn(TASK_COLOR_HEX,value) ? TASK_COLOR_HEX[value] : TASK_COLOR_HEX.blue;
