import {getAdminClient, RagError} from './rag.ts'

/** Persist display fields in Auth, the same source cloudPrincipal reads on every device. */
export async function saveCloudProfile(authId: string, profile: {name:string;education:string|null;university:string|null;program_year:string|null}) { // Sparar profiluppgifter
  const {data,error}=await getAdminClient().auth.admin.updateUserById(authId,{user_metadata:{
    full_name:profile.name,education:profile.education,university:profile.university,program_year:profile.program_year,
  }})
  if(error || !data.user)throw new RagError(503,'Profilen kunde inte sparas i Supabase. Försök igen.')
}
