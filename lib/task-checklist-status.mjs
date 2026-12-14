/**
 * @param {'To do'|'In progress'|'Done'|'On Hold'} status
 * @param {{done:boolean}[] | undefined} items
 * @returns {'To do'|'In progress'|'Done'|'On Hold'}
 */
export function checklistStatus(status,items) {
 if(!items?.length)return status;
 if(items.every(item=>item.done))return 'Done';
 if(status==='Done')return items.some(item=>item.done)?'In progress':'To do';
 return status;
}
