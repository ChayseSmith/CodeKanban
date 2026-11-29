import * as React from 'react';
import { MdArchive, MdFilterAlt, MdMenu, MdRefresh } from 'react-icons/md';
import { useNavigate, useLocation } from 'react-router-dom';
import { styled } from 'styled-components';
import LogoImage from '../assets/icon.svg';
import { actions, selectors } from '../store';
import { vscode } from '../../vscode';
import { IconButton } from './shared/IconButton';
import { Menu } from './shared/Menu';
import { TextXs } from './shared/Text';

type Props = {
  title: string;
};

const Container = styled.div`
  width: 100vw;
  height: var(--header-height);
  display: flex;
  align-items: center;
  background-color: var(--header-color);
  margin-bottom: 16px;
  justify-content: space-between;
  box-shadow: var(--shadow-sm);
`;

const LogoContainer = styled.div`
  display: flex;
  align-items: center;
`;

const Title = styled.div`
  font-size: 1.125rem;
  font-weight: 800;
  color: var(--secondary-color);
  text-align: center;
`;

const Logo = styled.div`
  width: 32px;
  height: 32px;
  margin: 8px;
  object-fit: contain;
  padding-top: 8px;
`;

export const Header = ({ title }: Props) => {
  const searchLabels = selectors.useFilterLabels();
  const menuClose = actions.useMenuClose();
  const navigate = useNavigate();
  const location = useLocation();
  return (
    <Container>
      <LogoContainer>
        <Logo>
          <LogoImage />
        </Logo>
        <Title>{title}</Title>
      </LogoContainer>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '8px',
          gap: '8px',
        }}
      >
        <IconButton
          icon={<MdRefresh />}
          onClick={() => {
            menuClose();
            vscode.postMessage({ type: 'reload' });
          }}
          title="Reload kanban file"
        />
        <IconButton
          icon={<MdFilterAlt />}
          active={location.pathname === '/filters' || (searchLabels.size ?? 0) > 0}
          onClick={() => {
            menuClose();
            navigate('/filters', { state: { backgroundLocation: location } });
          }}
        />
        {(searchLabels.size ?? 0) > 0 && <TextXs style={{ marginBottom: '4px' }}>{searchLabels.size}</TextXs>}
      </div>
      <div style={{ padding: '2px', paddingRight: '16px' }}>
        <Menu
          id={`main-menu`}
          position="left"
          icon={<MdMenu />}
          items={[
            {
              icon: <MdArchive />,
              text: 'Archived List',
              onClick() {
                navigate('/archive/lists', {
                  state: { backgroundLocation: location },
                });
              },
            },
            {
              icon: <MdArchive />,
              text: 'Archived cards',
              onClick() {
                navigate('/archive/cards', {
                  state: { backgroundLocation: location },
                });
              },
            },
          ]}
        />
      </div>
    </Container>
  );
};
