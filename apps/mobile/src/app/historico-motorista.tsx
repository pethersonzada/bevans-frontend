import {useLocalSearchParams,useRouter} from 'expo-router';
import {Screen} from '../components/ui/Primitives';
import {HistoricoTurma} from '../components/HistoricoTurma';
import {AsyncState} from '../components/AsyncState';
import {useAuth} from '../contexts/AuthContext';
export default function HistoricoMotorista(){
 const router=useRouter(),{turmaId}=useLocalSearchParams<{turmaId:string}>(),{user}=useAuth();
 const id=Number(turmaId);
 return <Screen title="Histórico de viagens" onBack={()=>router.back()}>{user.id&&Number.isSafeInteger(id)&&id>0?<HistoricoTurma key={`${user.id}:${id}`} turmaId={id} owner={user.id} motorista initialOpen/>:<AsyncState message="Selecione uma turma para consultar o histórico."/>}</Screen>;
}
