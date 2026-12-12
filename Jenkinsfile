pipeline {
    agent any

    options {
        skipDefaultCheckout(true)
    }

    stages {

        stage('Checkout') {
            steps {
                echo 'Getting latest code from GitHub...'
                checkout scm
            }
        }

        stage('Check Environment') {
            steps {
                bat 'node --version'
                bat 'npm --version'
            }
        }

        stage('Frontend Dependencies') {
            steps {
                dir('frontend') {
                    echo 'Installing frontend dependencies...'
                    bat 'npm install'
                }
            }
        }

        stage('Frontend Build') {
            steps {
                dir('frontend') {
                    echo 'Building React application...'
                    bat 'npm run build'
                }
            }
        }

        stage('Backend Dependencies') {
            steps {
                dir('backend') {
                    echo 'Installing backend dependencies...'
                    bat 'npm install'
                }
            }
        }

        stage('Backend Tests') {
            steps {
                dir('backend') {
                    echo 'Running backend tests...'
                    bat 'npm test -- --passWithNoTests'
                }
            }
        }
    }

    post {
        success {
            echo 'LearnHub CI Pipeline Completed Successfully!'
        }

        failure {
            echo 'LearnHub CI Pipeline Failed!'
        }
    }
}
