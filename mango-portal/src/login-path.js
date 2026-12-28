const routes=new Set(['/footprint','/admin/footprint','/work','/lab','/ops','/admin/apps','/admin/configuration','/admin/antivirus']);

// Use the same list before and after Mango ID authentication.
export function loginPath(target){
 return routes.has(target)?target:'/';
}
