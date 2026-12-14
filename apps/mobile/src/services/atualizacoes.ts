import {requireOptionalNativeModule} from 'expo';
import {Platform} from 'react-native';
import {createUpdateController,type UpdateTransport} from '../../../../packages/updates/controller.ts';
const native=Platform.OS==='android'?requireOptionalNativeModule<UpdateTransport>('BevansUpdates'):null;
export const atualizacoes=createUpdateController(native);
