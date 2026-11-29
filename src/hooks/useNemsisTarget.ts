import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { getActiveCompanyId, NO_COMPANY } from '@/lib/company-scope';
import { resolveNemsisTarget, type NemsisTargetId } from '@/lib/nemsis/ga/targets';
/** Target reads fail closed so an unavailable setting cannot submit a GA PCR as 3.5.1. */
export function useNemsisTarget(companyId?: string | null) {
 const [state,setState]=useState<{target:NemsisTargetId;loading:boolean;error:boolean}>({target:'nemsis-3.5.1',loading:true,error:false});
 useEffect(()=>{let alive=true;setState({target:'nemsis-3.5.1',loading:true,error:false});void(async()=>{
  const active=(await getActiveCompanyId()) ?? NO_COMPANY;
  if(companyId && companyId!==active){if(alive)setState({target:'nemsis-3.5.1',loading:false,error:true});return;}
  const {data,error}=await supabase.from('company_settings').select('nemsis_export_target').eq('company_id',active).maybeSingle();
  if(alive)setState({target:resolveNemsisTarget(data?.nemsis_export_target).id,loading:false,error:!!error});
 })();return()=>{alive=false;};},[companyId]);
 return state;
}
