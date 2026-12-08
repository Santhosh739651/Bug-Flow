import React from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { ThemeProvider } from './context/ThemeContext';
import ProtectedRoute from './components/layout/ProtectedRoute';
import AppLayout from './components/layout/AppLayout';

import LoginPage from './pages/auth/LoginPage';
import AdminLoginPage from './pages/auth/AdminLoginPage';
import RegisterPage from './pages/auth/RegisterPage';
import DashboardPage from './pages/dashboard/DashboardPage';
import IssuesListPage from './pages/issues/IssuesListPage';
import CreateIssuePage from './pages/issues/CreateIssuePage';
import IssueDetailPage from './pages/issues/IssueDetailPage';
import EditIssuePage from './pages/issues/EditIssuePage';
import SprintPlanningPage from './pages/sprints/SprintPlanningPage';
import ProjectsPage from './pages/projects/ProjectsPage';
import UsersPage from './pages/users/UsersPage';
import ReportsPage from './pages/reports/ReportsPage';
import AnalyticsPage from './pages/analytics/AnalyticsPage';
import ProfilePage from './pages/profile/ProfilePage';
import GitHubIntegrationPage from './pages/github/GitHubIntegrationPage';
import CICDPage from './pages/cicd/CICDPage';
import NotFoundPage from './pages/NotFoundPage';

function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <AuthProvider>
          <ToastProvider>
          <Routes>
            {/* Public Auth Routes */}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/admin" element={<AdminLoginPage />} />
            <Route path="/register" element={<RegisterPage />} />

            {/* Authenticated Application Routes wrapped in AppLayout */}
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <AppLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<DashboardPage />} />
              <Route path="issues" element={<IssuesListPage />} />
              <Route path="issues/create" element={<CreateIssuePage />} />
              <Route path="issues/:id" element={<IssueDetailPage />} />
              <Route path="issues/:id/edit" element={<EditIssuePage />} />
              <Route path="sprints" element={<SprintPlanningPage />} />
              <Route path="projects" element={<ProjectsPage />} />
              <Route path="analytics" element={<AnalyticsPage />} />
              <Route path="github" element={<GitHubIntegrationPage />} />
              <Route path="cicd" element={<CICDPage />} />
              <Route
                path="users"
                element={
                  <ProtectedRoute allowedRoles={['Admin', 'Project Manager']}>
                    <UsersPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="reports"
                element={
                  <ProtectedRoute allowedRoles={['Admin', 'Project Manager']}>
                    <ReportsPage />
                  </ProtectedRoute>
                }
              />
              <Route path="profile" element={<ProfilePage />} />
            </Route>

            {/* 404 Catch-All */}
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  </ThemeProvider>
  );
}

export default App;
