import { useThemeRevision } from '../hooks/useThemeRevision';
import { Modal, type ModalProps } from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { AppAlertModalLayer, useModalAlertClose } from '../contexts/AppAlertContext';

export function AppModal({ children, ...props }: ModalProps) {
    useThemeRevision();
    const close = useModalAlertClose();
    const { user } = useAuth();
    return <Modal supportedOrientations={user.tipo === 'MOTORISTA' ? ['portrait', 'landscape-left', 'landscape-right'] : ['portrait']} {...props} onRequestClose={event => close(() => props.onRequestClose?.(event))}>{props.visible && <AppAlertModalLayer>{children}</AppAlertModalLayer>}</Modal>;
}
