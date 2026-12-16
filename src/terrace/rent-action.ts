import { icon } from './icons'

export function rentAction(symbol:string,title:string,content:string) {
 return `<details class="rent-action" name="rent-action">
  <summary>${icon(symbol)}${title}</summary>
  ${content}
 </details>`
}
