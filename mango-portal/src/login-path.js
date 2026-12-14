const routes=new Set(['/work','/work/admin/mail','/work/admin/ai','/lab','/ops','/admin/apps','/admin/configuration','/admin/antivirus']);

// Use the same list before and after Mango ID authentication.
export function loginPath(target){
 return routes.has(target)?target:'/';
}
